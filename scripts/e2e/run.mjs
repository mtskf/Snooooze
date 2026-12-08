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
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import scenarios from './scenarios.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TIMEOUT_MS = 30_000;

function git(...args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.trim();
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
    if (!existsSync(override)) throw new Error(`CHROME_FOR_TESTING does not exist: ${override}`);
    return override;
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
  const pending = new Map();
  const listeners = new Set();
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
    send(method, params = {}, sessionId) {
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
  await cdp.send('Page.navigate', { url: `${baseUrl}/${path}` }, sessionId);

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (exceptionDetails) throw new Error(`evaluate failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  };
  return {
    errors,
    evaluate,
    // Fails as soon as the page has thrown, instead of waiting out the timeout.
    waitFor: (expression, timeout) => waitFor(() => {
      if (errors.length) throw new Error(errors.join('\n'));
      return evaluate(expression);
    }, expression, timeout),
    async close() {
      stop();
      await cdp.send('Target.closeTarget', { targetId });
    },
  };
}

async function main() {
  const sha = git('rev-parse', 'HEAD');
  const dirty = git('status', '--porcelain') !== '';
  const work = mkdtempSync(join(tmpdir(), 'snooooze-e2e-'));
  const buildDir = join(work, 'build');
  const profile = join(work, 'profile');
  let chrome;
  try {
    const chromePath = findChrome();
    console.log(`Chrome: ${chromePath}`);

    const build = spawnSync('pnpm', ['exec', 'vite', 'build', '--outDir', buildDir, '--emptyOutDir', '--logLevel', 'warn'],
      { cwd: root, stdio: 'inherit' });
    if (build.status !== 0) throw new Error('build failed');

    chrome = spawn(chromePath, [
      '--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
      `--disable-extensions-except=${buildDir}`, `--load-extension=${buildDir}`,
      '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--disable-background-networking', '--disable-component-update',
    ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    let stderr = '';
    chrome.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    const exited = new Promise((_, reject) => chrome.on('exit', (code) =>
      reject(new Error(`Chrome exited early (code ${code}):\n${stderr}`))));
    exited.catch(() => {});

    const cdp = connect(chrome);
    const worker = await Promise.race([exited, waitFor(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'));
    }, 'the extension service worker')]);
    const baseUrl = worker.url.match(/^chrome-extension:\/\/[a-p]{32}/)[0];
    console.log(`Extension: ${baseUrl}`);

    let failed = 0;
    for (const scenario of scenarios) {
      const pages = [];
      const ctx = { open: async (path) => { const p = await openPage(cdp, baseUrl, path); pages.push(p); return p; } };
      try {
        await Promise.race([exited, scenario.run(ctx)]);
        const errors = pages.flatMap((p) => p.errors);
        if (errors.length) throw new Error(errors.join('\n'));
        console.log(`PASS ${scenario.name}`);
      } catch (err) {
        failed++;
        const pageErrors = pages.flatMap((p) => p.errors).filter((e) => !err.message.includes(e));
        const detail = [err.message, ...pageErrors].join('\n').replaceAll('\n', '\n  ');
        console.log(`FAIL ${scenario.name}\n  ${detail}`);
      } finally {
        for (const p of pages) await p.close().catch(() => {});
      }
    }
    return failed === 0;
  } finally {
    if (chrome && chrome.exitCode === null) {
      const gone = new Promise((r) => chrome.once('exit', r));
      chrome.kill();
      // A wedged Chrome can ignore SIGTERM; never let cleanup hang the run.
      const force = setTimeout(() => chrome.kill('SIGKILL'), 5000);
      await gone;
      clearTimeout(force);
    }
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    console.log(`Tested HEAD ${sha}${dirty ? ' + uncommitted changes (this result does not certify the SHA)' : ''}`);
  }
}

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
