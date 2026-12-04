// Rebuilds the Chrome Web Store images in docs/store/ from a real build.
//
//   pnpm exec vite build --outDir /tmp/snz-build --emptyOutDir
//   CHROME="/path/to/Chrome for Testing" node scripts/store-assets/capture.mjs /tmp/snz-build
//
// It loads the build as an unpacked extension in a headless Chrome for Testing
// (branded Chrome ignores --load-extension), imports demo tabs through the
// extension's own import message, captures the popup and options pages, then
// screenshots each slide of slides.html, which lays those captures out.
// Run it between 08:00 and 16:00 local time: before 8 AM the popup's T row
// reads "This morning", from 5 PM "This evening" is hidden, and the demo tabs
// due today must still be in the future. The hero caption assumes daytime.
// No dependencies: it talks to Chrome over the DevTools protocol with Node's
// built-in fetch and WebSocket (Node 22+).
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const buildDir = resolve(process.argv[2] ?? '');
const chrome = process.env.CHROME;
if (!process.argv[2] || !chrome) {
  console.error('usage: CHROME=<Chrome for Testing binary> node capture.mjs <buildDir>');
  process.exit(1);
}
const hour = new Date().getHours();
if (hour < 8 || hour >= 16) {
  console.error('run between 08:00 and 16:00 local time: the popup and the demo tabs depend on the clock');
  process.exit(1);
}
const outDir = resolve(here, '../../docs/store');

const SLIDES = [
  ['hero', 'screenshot-1-snooze.png', 1280, 800],
  ['window', 'screenshot-2-window.png', 1280, 800],
  ['list', 'screenshot-3-list.png', 1280, 800],
  ['settings', 'screenshot-4-settings.png', 1280, 800],
  ['themes', 'screenshot-5-themes.png', 1280, 800],
  ['promo', 'promo-tile-440x280.png', 440, 280],
];

let exited = false;
let launchError;
let port;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const http = async (path, method = 'GET') => (await fetch(`http://127.0.0.1:${port}${path}`, { method })).json();

async function waitFor(fn, label) {
  for (let i = 0; i < 80; i++) {
    if (exited) throw new Error(`Chrome exited while waiting for ${label}${launchError ? `: ${launchError.message}` : ''}`);
    try { const v = await fn(); if (v) return v; } catch { /* not ready yet */ }
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${label}`);
}

// Every command settles: with Chrome's reply, when the socket closes, or after 30 s,
// so a target that dies mid-command cannot hang the run before Chrome is killed.
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let id = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (!Number.isInteger(m.id)) return; // events carry no id
    const settle = pending.get(m.id);
    if (typeof settle !== 'function') return;
    pending.delete(m.id);
    settle(m);
  };
  await new Promise((res, rej) => {
    const fail = () => { clearTimeout(timer); rej(new Error(`could not connect to ${wsUrl}`)); };
    const timer = setTimeout(() => { ws.close(); fail(); }, 10000);
    ws.onopen = () => { clearTimeout(timer); res(); };
    ws.onerror = fail;
    ws.onclose = fail;
  });
  ws.onclose = () => {
    for (const settle of pending.values()) settle({ error: { message: 'connection closed' } });
    pending.clear();
  };
  return {
    send: (method, params = {}) => new Promise((res, rej) => {
      const n = ++id;
      const timer = setTimeout(() => { pending.delete(n); rej(new Error(`${method}: no reply in 30 s`)); }, 30000);
      pending.set(n, (m) => {
        clearTimeout(timer);
        if (m.error) rej(new Error(`${method}: ${m.error.message}`));
        else res(m.result);
      });
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: n, method, params }));
      else { clearTimeout(timer); pending.delete(n); rej(new Error(`${method}: connection closed`)); }
    }),
    close: () => ws.close(),
  };
}

async function evaluate(page, expression) {
  const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

// `ready` is a page expression that is true once the content to capture is on screen,
// so a page whose bundle failed (an empty document) stops the run instead of being shot.
async function openPage(url, width, height, scale, ready) {
  const target = await http('/json/new?about:blank', 'PUT');
  const page = await connect(target.webSocketDebuggerUrl);
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  const nav = await page.send('Page.navigate', { url });
  if (nav.errorText) throw new Error(`${url}: ${nav.errorText}`);
  await waitFor(() => evaluate(page, `location.href !== 'about:blank' && document.readyState === 'complete' && (${ready})`), `${url} to render`);
  await sleep(1200); // let favicons and fonts settle
  return page;
}

async function shot(page, file, height) {
  const params = { format: 'png', captureBeyondViewport: true };
  if (height) {
    const width = await evaluate(page, 'innerWidth');
    params.clip = { x: 0, y: 0, width, height, scale: 1 };
  }
  const { data } = await page.send('Page.captureScreenshot', params);
  writeFileSync(file, Buffer.from(data, 'base64'));
}

// Demo tabs: real public pages, spread over the groups the list shows.
function demoStorage() {
  const now = Date.now();
  const at = (days, hour) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.getTime(); };
  const gh = 'https://github.githubassets.com/favicons/favicon-dark.svg';
  const wiki = 'https://en.wikipedia.org/favicon.ico';
  const cr = 'https://developer.chrome.com/favicon.ico';
  const group = 'b1f6c0de-0000-4000-8000-000000000001';
  const tabs = [
    ['https://github.com/mtskf/Snooooze/pulls', 'Pull requests · mtskf/Snooooze', gh, now + 3600e3],
    ['https://github.com/mtskf/Snooooze/issues', 'Issues · mtskf/Snooooze', gh, at(0, 17)],
    ['https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/toSorted', 'Array.prototype.toSorted() - JavaScript | MDN', 'https://developer.mozilla.org/favicon.ico', at(1, 8)],
    ['https://en.wikipedia.org/wiki/Circadian_rhythm', 'Circadian rhythm - Wikipedia', wiki, at(1, 8)],
    ['https://en.wikipedia.org/wiki/Pomodoro_Technique', 'Pomodoro Technique - Wikipedia', wiki, at(2, 8)],
    ['https://developer.chrome.com/docs/extensions', 'Chrome Extensions | Chrome for Developers', cr, at(4, 8)],
    ['https://news.ycombinator.com/', 'Hacker News', 'https://news.ycombinator.com/favicon.ico', at(7, 8), group],
    ['https://en.wikipedia.org/wiki/Melbourne', 'Melbourne - Wikipedia', wiki, at(7, 8), group],
    ['https://developer.chrome.com/docs/lighthouse', 'Lighthouse | Chrome for Developers', cr, at(7, 8), group],
    ['https://en.wikipedia.org/wiki/Getting_Things_Done', 'Getting Things Done - Wikipedia', wiki, at(30, 8)],
  ];
  const storage = { version: 2, items: {}, schedule: {} };
  tabs.forEach(([url, title, favicon, popTime, groupId = null], i) => {
    const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
    storage.items[id] = { id, url, title, favicon, creationTime: now - (i + 1) * 60e3, popTime, groupId, index: i };
    (storage.schedule[String(popTime)] ||= []).push(id);
  });
  return storage;
}

// One temp root per run for the raw captures and the Chrome profile. Everything
// after it runs inside try, so the root is removed however the run ends.
const tempRoot = mkdtempSync(join(tmpdir(), 'snz-capture-'));
const rawDir = join(tempRoot, 'raw');
const profile = join(tempRoot, 'profile');
let proc;
try {
  mkdirSync(rawDir);
  proc = spawn(chrome, [
    // Port 0: Chrome picks a free port and writes it to DevToolsActivePort in this
    // run's profile, so the script never drives another browser on a fixed port.
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    `--disable-extensions-except=${buildDir}`, `--load-extension=${buildDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--lang=en-GB', 'about:blank',
  ], { stdio: 'ignore' });
  // A failed launch (e.g. a wrong CHROME path) emits 'error' and never 'exit'.
  proc.on('exit', () => { exited = true; });
  proc.on('error', (e) => { exited = true; launchError = e; });

  port = await waitFor(() => readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0], 'DevToolsActivePort');
  const extId = await waitFor(async () => {
    const sw = (await http('/json/list')).find((t) => t.type === 'service_worker' && t.url.endsWith('/assets/background.js'));
    return sw && new URL(sw.url).host;
  }, 'the extension service worker');
  const base = `chrome-extension://${extId}/src`;
  // The worker answers a failed request with { error } rather than rejecting.
  const message = async (page, msg) => {
    const res = await evaluate(page, `chrome.runtime.sendMessage(${JSON.stringify(msg)})`);
    if (!res || res.error) throw new Error(`${msg.action} failed: ${JSON.stringify(res)}`);
    return res;
  };

  const text = (t) => `document.body.innerText.includes(${JSON.stringify(t)})`;
  const options = await openPage(`${base}/options/index.html`, 1280, 800, 2, text('Snoozed'));
  const demo = demoStorage();
  const imported = await message(options, { action: 'importTabs', data: demo });
  const expected = Object.keys(demo.items).length;
  if (!imported.success || imported.addedCount !== expected) {
    throw new Error(`import added ${imported.addedCount} of ${expected} demo tabs: ${JSON.stringify(imported)}`);
  }

  for (const appearance of ['default', 'vivid', 'heatmap']) {
    await message(options, { action: 'setSettings', data: { appearance } });
    const popup = await openPage(`${base}/popup/index.html`, 350, 600, 2, text('Pick Date'));
    const height = await evaluate(popup, 'document.body.scrollHeight');
    await shot(popup, join(rawDir, `popup-${appearance}.png`), height);
    if (appearance === 'default') {
      // Holding Shift switches the popup to the window scope.
      await popup.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 8 });
      await waitFor(() => evaluate(popup, `document.getElementById('scope-window')?.dataset.state === 'checked'`), 'the window scope');
      await sleep(400); // let the scope cards finish their transition
      await shot(popup, join(rawDir, 'popup-default-window.png'), height);
    }
    popup.close();
  }
  await message(options, { action: 'setSettings', data: { appearance: 'default' } });

  for (const [hash, file, shown] of [['', 'options-list.png', 'Getting Things Done'], ['#settings', 'options-settings-full.png', 'Snooze Timing']]) {
    const page = await openPage(`${base}/options/index.html${hash}`, 1280, 800, 2, text(shown));
    await shot(page, join(rawDir, file), await evaluate(page, 'document.documentElement.scrollHeight'));
    page.close();
  }
  options.close();

  mkdirSync(outDir, { recursive: true });
  // The slides reference the captures by relative path, so lay them out side by side.
  copyFileSync(join(here, 'slides.html'), join(rawDir, 'slides.html'));
  copyFileSync(join(here, '../../docs/assets/logo.svg'), join(rawDir, 'logo.svg'));
  const slides = `file://${join(rawDir, 'slides.html')}`;
  for (const [id, file, width, height] of SLIDES) {
    // The requested slide must be the one shown (.slide:target), with all its images loaded.
    const shown = `[...(document.querySelector('.slide:target#${id}')?.querySelectorAll('img') ?? [])]`;
    const page = await openPage(`${slides}#${id}`, width, height, 1, `${shown}.length > 0 && ${shown}.every((i) => i.complete && i.naturalWidth > 0)`);
    await shot(page, join(outDir, file));
    page.close();
    console.log(`docs/store/${file}`);
  }
} finally {
  if (proc && !exited) {
    const closed = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await closed;
  }
  rmSync(tempRoot, { recursive: true, force: true });
}
