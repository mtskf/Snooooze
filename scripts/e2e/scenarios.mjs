// Scenarios for `pnpm e2e` (see run.mjs). Each one gets `manifest` (the built
// manifest.json) and `open(path)`, which opens an extension page by its path in
// the build and returns { evaluate(expr), waitFor(expr, timeout?), close() }.
// A scenario fails if it throws, or if any page it opened throws an exception
// or logs console.error; the first failure stops the run. The runner closes the
// scenario's tabs afterwards; open() stops working once run() returns. Await
// all of a scenario's work inside run(): work left running in a page after it
// returns (e.g. a timer that opens a tab) is outside the runner's isolation.
// The 60 s scenario deadline is a timer on the runner's own event loop, so
// await and poll (page.waitFor); never busy-wait synchronously.
// Open only the extension's own pages (or fixtures you start for the run).

import { createServer } from 'node:http';

// The page the manifest declares must render that page's own UI: a control
// only it has, so loading the other page or bundle fails.
const has = (selector) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

// A page on loopback, served only while `fn` runs: the popup snoozes only
// http(s) tabs, so the tab to snooze cannot be an extension page.
async function withFixture(fn) {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>e2e fixture</title><link rel="icon" href="data:,">');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}/fixture`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

export default [
  {
    name: 'popup renders',
    async run({ manifest, open }) {
      const page = await open(manifest.action.default_popup);
      await page.waitFor(has('button[aria-label="Snoozed tabs"]'));
    },
  },
  {
    name: 'options page renders',
    async run({ manifest, open }) {
      const page = await open(manifest.options_page);
      await page.waitFor(has('[role="tablist"]'));
    },
  },
  {
    // The popup snoozes a real tab through the service worker, which closes it;
    // Restore in the options list reopens it in a new window.
    name: 'snooze from the popup, then restore',
    async run({ manifest, open }) {
      await withFixture(async (url) => {
        const fixtureTabs = `chrome.tabs.query({ url: ${JSON.stringify(url)} })`;
        const options = await open(manifest.options_page);
        const windowId = await options.evaluate(
          `chrome.windows.create({ url: ${JSON.stringify(url)} }).then((w) => w.id)`);
        await options.waitFor(`${fixtureTabs}.then((t) => t[0]?.status === 'complete')`);

        // The popup runs in a tab here; move it into the fixture's window so
        // "Window" scope covers the fixture (the popup's own page is skipped).
        const popup = await open(manifest.action.default_popup);
        await popup.waitFor(has('#scope-window'));
        await popup.evaluate(`chrome.tabs.getCurrent()
          .then((t) => chrome.tabs.move(t.id, { windowId: ${windowId}, index: -1 }))
          .then(() => document.getElementById('scope-window').click())`);
        // Snooze reads the scope React rendered, so wait for the switch to land.
        await popup.waitFor(has('#scope-window[aria-checked="true"]'));
        await popup.evaluate(`[...document.querySelectorAll('button')]
          .find((b) => b.textContent.includes('Later today')).click()`);

        await options.waitFor(`${fixtureTabs}.then((t) => t.length === 0)`);
        await options.waitFor(has('button[aria-label^="Restore "]'));
        await options.evaluate(`document.querySelector('button[aria-label^="Restore "]').click()`);
        await options.waitFor(`${fixtureTabs}.then((t) => t.length === 1)`);
        await options.waitFor(`!(${has('button[aria-label^="Restore "]')})`);
      });
    },
  },
];
