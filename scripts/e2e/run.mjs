// `pnpm e2e`: loads a fresh build of the extension into a headless Chrome for
// Testing and runs the scenarios in ./scenarios.mjs against it.
//
// This file is the reviewed launch/connect part. It is what the user approved
// for unattended runs (2026-12-08): it drives only a Chrome it launched itself,
// with a new temp profile, over --remote-debugging-pipe (no port is opened),
// and it prints the git HEAD it tested. Scenarios must open only the
// extension's own pages (or fixtures started for the run). Changes to this file
// go through review before workers rely on them; new checks go in scenarios.mjs.
//
// Chrome for Testing is found under ~/.cache/puppeteer (newest version first),
// or set CHROME_FOR_TESTING to its binary. It is never installed from here.
// No dependencies: Node built-ins only.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import scenarios from './scenarios.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TIMEOUT_MS = 30_000;
const SCENARIO_TIMEOUT_MS = 60_000;
const BUILD_TIMEOUT_MS = 120_000;
const TEARDOWN_TIMEOUT_MS = 30_000;
const GIT_TIMEOUT_MS = 30_000;

// The tested SHA is part of the result, so a git failure must stop the run.
// Inherited GIT_* variables (GIT_DIR, GIT_WORK_TREE, ...) are dropped so git
// reads this checkout's own metadata.
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
function git(...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: gitEnv, timeout: GIT_TIMEOUT_MS, killSignal: 'SIGKILL' });
  if (r.error?.code === 'ETIMEDOUT') throw new Error(`git ${args.join(' ')} did not finish in ${GIT_TIMEOUT_MS} ms`);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout.trim();
}

// Binary path inside one unpacked Chrome for Testing download, per platform.
const BINARIES = {
  darwin: ['chrome-mac-arm64', 'chrome-mac-x64'].map((d) =>
    join(d, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')),
  linux: [join('chrome-linux64', 'chrome')],
  win32: [join('chrome-win64', 'chrome.exe')],
};

function findChrome() {
  const override = process.env.CHROME_FOR_TESTING;
  if (override) {
    const bin = resolve(override);
    if (!existsSync(bin)) throw new Error(`CHROME_FOR_TESTING does not exist: ${bin}`);
    return bin;
  }
  const cache = join(homedir(), '.cache/puppeteer/chrome');
  const versionOf = (dir) => (dir.match(/\d+(\.\d+)*$/)?.[0] ?? '0').split('.').map(Number);
  const newestFirst = (a, b) => {
    const [va, vb] = [versionOf(a), versionOf(b)];
    for (let i = 0; i < Math.max(va.length, vb.length); i++) {
      if ((va[i] ?? 0) !== (vb[i] ?? 0)) return (vb[i] ?? 0) - (va[i] ?? 0);
    }
    return 0;
  };
  const dirs = existsSync(cache) ? readdirSync(cache).sort(newestFirst) : [];
  for (const dir of dirs) {
    for (const rel of BINARIES[process.platform] ?? []) {
      const bin = join(cache, dir, rel);
      if (existsSync(bin)) return bin;
    }
  }
  throw new Error(
    `Chrome for Testing not found in ${cache}. Set CHROME_FOR_TESTING to its binary. ` +
    'This script does not install it (branded Chrome ignores --load-extension).');
}

// CDP over the pipe: fd 3 carries commands to Chrome, fd 4 carries replies and
// events, each message JSON terminated by NUL.
function connect(child) {
  let nextId = 1;
  let buffer = '';
  let broken = null;
  const pending = new Map();
  const listeners = new Set();
  // `lost` rejects when the pipe breaks, so waits on anything (not only CDP
  // replies) end at once. Every pending and later command fails too.
  let rejectLost;
  const lost = new Promise((_, reject) => { rejectLost = reject; });
  lost.catch(() => {});
  const breakPipe = (why) => {
    broken ??= why;
    rejectLost(new Error(broken));
    for (const call of pending.values()) call.reject(new Error(`${call.method}: ${broken}`));
    pending.clear();
  };
  child.stdio[3].on('error', (err) => breakPipe(`CDP pipe write failed: ${err.message}`));
  child.stdio[4].on('error', (err) => breakPipe(`CDP pipe read failed: ${err.message}`));
  child.stdio[4].on('close', () => breakPipe('CDP pipe closed'));
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const msg = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const call = pending.get(msg.id);
      if (call) {
        pending.delete(msg.id);
        if (msg.error) call.reject(new Error(`${call.method}: ${msg.error.message}`));
        else call.resolve(msg.result);
      } else {
        for (const listener of listeners) listener(msg);
      }
    }
  });
  return {
    lost,
    send(method, params = {}, sessionId) {
      if (broken) return Promise.reject(new Error(`${method}: ${broken}`));
      const id = nextId++;
      child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
      // A reply that never comes must fail the run, not hang it.
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`${method}: no reply from Chrome in ${TIMEOUT_MS} ms`));
        }, TIMEOUT_MS);
        const done = (fn) => (value) => { clearTimeout(timer); fn(value); };
        pending.set(id, { method, resolve: done(resolve), reject: done(reject) });
      });
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// Starts Chrome with the CDP pipe on fds 3 and 4. `gone` settles once with the
// reason, however Chrome goes away: it failed to start, exited, or was killed
// by a signal. It is set up at launch so no exit can be missed later.
function launch(chromePath, args) {
  const child = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  child.gone = new Promise((resolve) => {
    child.once('error', (err) => resolve(`Chrome failed to start: ${err.message}`));
    child.once('exit', (code, signal) => resolve(`Chrome exited early (${signal ?? `code ${code}`})`));
  });
  child.stderrTail = () => stderr;
  return child;
}

async function waitFor(check, what, timeout = TIMEOUT_MS) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// Opens an extension page in a new tab. The tab starts blank so exception and
// console-error listeners are on before the page's own scripts run.
async function openPage(cdp, baseUrl, path) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [];
  let closing;
  const stop = cdp.onEvent((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(`exception: ${d.exception?.description ?? d.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    }
  });
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Page.enable', {}, sessionId);
  const { errorText } = await cdp.send('Page.navigate', { url: `${baseUrl}/${path}` }, sessionId);
  if (errorText) throw new Error(`open(${path}) failed: ${errorText}`);

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (exceptionDetails) throw new Error(`evaluate failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  };
  return {
    errors,
    // Called by the runner when the scenario ends, after its errors are read.
    stopListening: stop,
    evaluate,
    // Fails as soon as the page has thrown, instead of waiting out the timeout.
    waitFor: (expression, timeout) => waitFor(() => {
      if (errors.length) throw new Error(errors.join('\n'));
      return evaluate(expression);
    }, expression, timeout),
    // With E2E_SCREENSHOTS set to a directory, saves the whole page there as
    // <name>.png once its animations have finished (so an opening dialog is
    // caught at rest); without it, does nothing. Used to compare the look of
    // two builds, not to assert anything.
    async screenshot(name) {
      const dir = process.env.E2E_SCREENSHOTS;
      if (!dir) return;
      if (!/^[\w-]+$/.test(name)) throw new Error(`screenshot name must be [A-Za-z0-9_-]: ${name}`);
      await waitFor(() => evaluate(`document.getAnimations().every((a) => a.playState !== 'running')`),
        `animations to finish before screenshot ${name}`);
      // The viewport is grown to the page's full height for the capture:
      // captureBeyondViewport sometimes paints the part below it black.
      const { width, height } = await evaluate(
        `({ width: innerWidth, height: Math.max(innerHeight, document.documentElement.scrollHeight) })`);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
      try {
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        writeFileSync(join(resolve(dir), `${name}.png`), Buffer.from(data, 'base64'));
      } finally {
        await cdp.send('Emulation.clearDeviceMetricsOverride', {}, sessionId);
      }
    },
    // Idempotent, so a scenario may close a page more than once.
    close() {
      closing ??= cdp.send('Target.closeTarget', { targetId });
      return closing;
    },
  };
}

// Rejects after `ms`, so a scenario awaiting something that never settles
// still ends the run.
function deadline(ms, what) {
  let timer;
  const promise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not finish in ${ms} ms`)), ms);
  });
  return { promise, clear: () => clearTimeout(timer) };
}

// Runner-owned teardown after a passing scenario: closes every tab except the
// ones the browser started with, found through CDP rather than the scenario's
// page objects, so a replaced page.close cannot get in the way. A close reply
// only means closing has started (and a tab the scenario already closed can
// refuse a second close), so it waits until Chrome lists none of those tabs;
// page errors keep arriving until then.
async function closeScenarioTabs(cdp, keep) {
  const left = async () => (await cdp.send('Target.getTargets')).targetInfos
    .filter((t) => t.type === 'page' && !keep.has(t.targetId));
  for (const t of await left()) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
  await waitFor(async () => (await left()).length === 0, "the scenario's tabs to close", TEARDOWN_TIMEOUT_MS);
}

async function main() {
  // The SHA must be this checkout's, not an enclosing repo's.
  const top = git('rev-parse', '--show-toplevel');
  if (realpathSync(top) !== realpathSync(root)) throw new Error(`git root ${top} is not the project root ${root}`);
  const sha = git('rev-parse', '--verify', 'HEAD');
  let dirty = git('status', '--porcelain') !== '';
  const work = mkdtempSync(join(tmpdir(), 'snooooze-e2e-'));
  const buildDir = join(work, 'build');
  const profile = join(work, 'profile');
  let chrome;
  try {
    const chromePath = findChrome();
    console.log(`Chrome: ${chromePath}`);

    // Vite runs as one direct child so the deadline can kill it outright.
    const build = spawnSync(process.execPath,
      [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', buildDir, '--emptyOutDir', '--logLevel', 'warn'],
      { cwd: root, stdio: 'inherit', timeout: BUILD_TIMEOUT_MS, killSignal: 'SIGKILL' });
    if (build.error?.code === 'ETIMEDOUT') throw new Error(`build did not finish in ${BUILD_TIMEOUT_MS} ms`);
    if (build.status !== 0) throw new Error('build failed');
    // The tree may have changed while Vite read it; then the build is not that SHA.
    dirty ||= git('rev-parse', '--verify', 'HEAD') !== sha || git('status', '--porcelain') !== '';

    chrome = launch(chromePath, [
      '--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
      `--disable-extensions-except=${buildDir}`, `--load-extension=${buildDir}`,
      '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--disable-background-networking', '--disable-component-update',
    ]);
    const exited = chrome.gone.then((why) => { throw new Error(`${why}:\n${chrome.stderrTail()}`); });
    exited.catch(() => {});

    const manifest = JSON.parse(readFileSync(join(buildDir, 'manifest.json'), 'utf8'));
    // Browsers such as Edge run built-in extensions with their own service
    // workers, so ours is picked by the path the built manifest gives it.
    const workerPath = manifest.background?.service_worker?.replace(/^\.?\//, '');
    if (!workerPath) throw new Error('built manifest.json has no background.service_worker');
    const isOurWorker = (url) => /^chrome-extension:\/\/[a-p]{32}\//.test(url) && new URL(url).pathname === `/${workerPath}`;
    const cdp = connect(chrome);
    let startTabs = new Set();
    const seenWorkers = new Set();
    const worker = await Promise.race([exited, cdp.lost, waitFor(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      startTabs = new Set(targetInfos.filter((t) => t.type === 'page').map((t) => t.targetId));
      for (const t of targetInfos) if (t.type === 'service_worker') seenWorkers.add(t.url);
      return targetInfos.find((t) => t.type === 'service_worker' && isOurWorker(t.url));
    }, `the extension service worker /${workerPath}`).catch((err) => {
      throw new Error(`${err.message}; service workers seen: ${[...seenWorkers].join(', ') || 'none'}`);
    })]);
    const baseUrl = worker.url.match(/^chrome-extension:\/\/[a-p]{32}/)[0];
    console.log(`Extension: ${baseUrl}`);

    // The first failing scenario stops the run: whatever it left behind (tabs,
    // a still-running body, a dead browser) cannot affect a later scenario,
    // because none runs, and the browser is shut down below.
    for (const [i, scenario] of scenarios.entries()) {
      const pages = [];
      // open() retires when run() settles, and teardown waits for opens still in
      // flight, so a passing scenario cannot open a tab during the next one. A
      // late call gets a rejection that is already handled, so an unawaited one
      // cannot crash the run.
      const opening = new Set();
      const openErrors = [];
      let retired = false;
      const ctx = {
        manifest,
        open(path) {
          const late = retired;
          const p = late
            ? Promise.reject(new Error(`open(${path}) called after scenario "${scenario.name}" ended`))
            : openPage(cdp, baseUrl, path).then((page) => { pages.push(page); return page; });
          opening.add(p);
          // A failed open fails the scenario even if run() did not await it.
          p.catch((err) => { if (!late) openErrors.push(err); }).finally(() => opening.delete(p));
          return p;
        },
      };
      // A scenario may set its own `timeout` (ms) when it must wait on real time.
      const limit = deadline(scenario.timeout ?? SCENARIO_TIMEOUT_MS, `scenario "${scenario.name}"`);
      let cleanup;
      try {
        await Promise.race([exited, cdp.lost, limit.promise, scenario.run(ctx)]);
        limit.clear();
        retired = true;
        cleanup = deadline(TEARDOWN_TIMEOUT_MS, 'closing the scenario\'s tabs');
        const teardown = Promise.allSettled([...opening]).then(() => closeScenarioTabs(cdp, startTabs));
        await Promise.race([exited, cdp.lost, cleanup.promise, teardown]);
        if (openErrors.length) throw openErrors[0];
        // Checked after teardown, so errors raised while closing count too.
        const errors = pages.flatMap((p) => p.errors);
        if (errors.length) throw new Error(errors.join('\n'));
      } catch (err) {
        // Any rejection fails, whatever its value (even undefined).
        let message;
        try {
          message = err instanceof Error ? String(err.message) : `scenario rejected with ${String(err)}`;
        } catch {
          message = 'scenario rejected with a value that cannot be printed';
        }
        // Page errors and failed opens are reported even when something else
        // (e.g. a teardown timeout) is what ended the scenario.
        const opened = openErrors.map((e) => (e instanceof Error ? e.message : 'open() failed'));
        const extra = [...pages.flatMap((p) => p.errors), ...opened].filter((e) => !message.includes(e));
        console.log(`FAIL ${scenario.name}\n  ${[message, ...extra].join('\n').replaceAll('\n', '\n  ')}`);
        const left = scenarios.length - i - 1;
        if (left) console.log(`Stopped: ${left} later scenario(s) not run`);
        return false;
      } finally {
        limit.clear();
        cleanup?.clear();
        for (const p of pages) p.stopListening();
      }
      console.log(`PASS ${scenario.name}`);
    }
    return true;
  } finally {
    if (chrome) {
      // kill() is a no-op if Chrome is already gone; `gone` has then settled.
      chrome.kill();
      // A wedged Chrome can ignore SIGTERM; never let cleanup hang the run.
      const force = setTimeout(() => chrome.kill('SIGKILL'), 5000);
      await chrome.gone;
      clearTimeout(force);
    }
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    console.log(`Tested HEAD ${sha}${dirty ? ' + uncommitted changes (this result does not certify the SHA)' : ''}`);
  }
}

// Backstop: a run that never settles must not exit 0.
process.exitCode = 1;

main().then(
  (ok) => {
    console.log(ok ? 'E2E PASS' : 'E2E FAIL');
    process.exit(ok ? 0 : 1);
  },
  (err) => {
    console.error(`E2E ERROR: ${err.message}`);
    process.exit(1);
  },
);
