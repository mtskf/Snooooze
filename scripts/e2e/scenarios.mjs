// Scenarios for `pnpm e2e` (see run.mjs). Each one gets `manifest` (the built
// manifest.json) and `open(path)`, which opens an extension page by its path in
// the build and returns { evaluate(expr), waitFor(expr, timeout?),
// screenshot(name), close() }. screenshot() saves only when E2E_SCREENSHOTS
// names a directory, so two builds can be compared by eye; it asserts nothing.
// A scenario fails if it throws, or if any page it opened throws an exception
// or logs console.error; the first failure stops the run. The runner closes the
// scenario's tabs afterwards; open() stops working once run() returns. Await
// all of a scenario's work inside run(): work left running in a page after it
// returns (e.g. a timer that opens a tab) is outside the runner's isolation.
// The scenario deadline (60 s, or the scenario's own `timeout` in ms) is a
// timer on the runner's own event loop, so await and poll (page.waitFor);
// never busy-wait synchronously.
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
  // A failed bind rejects (failing the scenario) instead of an unhandled 'error' event.
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  try {
    return await fn(`http://127.0.0.1:${server.address().port}/fixture`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

// Opens the options page and a window holding the fixture tab, then a popup
// moved into that window with "Window" scope on. The popup runs in a tab here
// and skips its own page, so a snooze covers just the fixture.
async function popupInFixtureWindow(open, manifest, url) {
  const fixtureTabs = `chrome.tabs.query({ url: ${JSON.stringify(url)} })`;
  const options = await open(manifest.options_page);
  const windowId = await options.evaluate(
    `chrome.windows.create({ url: ${JSON.stringify(url)} }).then((w) => w.id)`);
  await options.waitFor(`${fixtureTabs}.then((t) => t[0]?.status === 'complete')`);
  const popup = await open(manifest.action.default_popup);
  await popup.waitFor(has('#scope-window'));
  await popup.evaluate(`chrome.tabs.getCurrent()
    .then((t) => chrome.tabs.move(t.id, { windowId: ${windowId}, index: -1 }))
    .then(() => document.getElementById('scope-window').click())`);
  // Snooze reads the scope React rendered, so wait for the switch to land.
  await popup.waitFor(has('#scope-window[aria-checked="true"]'));
  return { options, popup, fixtureTabs };
}

// Restore in the options list reopens the fixture. A window group restores
// into a new window, not an existing one. With `parts`, the Restore button's
// name (which says the day and time it restores at) must contain each of them.
async function restoreFixture(options, fixtureTabs, parts = []) {
  const restore = `[...document.querySelectorAll('button[aria-label^="Restore "]')]
    .find((b) => ${JSON.stringify(parts)}.every((p) => b.getAttribute('aria-label').includes(p)))`;
  await options.waitFor(`${restore} != null`);
  const windowsBefore = await options.evaluate(
    `chrome.windows.getAll().then((ws) => ws.map((w) => w.id))`);
  await options.evaluate(`${restore}.click()`);
  await options.waitFor(`${fixtureTabs}.then((t) => t.length === 1
    && !${JSON.stringify(windowsBefore)}.includes(t[0].windowId))`);
  await options.waitFor(`!(${has('button[aria-label^="Restore "]')})`);
}

// The calendar's controls, found by role, label and text rather than
// react-day-picker class names, so the same checks hold across its versions.
const CAL = `document.querySelector('[role="dialog"]')`;
const calMonthYear = `[...${CAL}.querySelectorAll('select:not(#repeat-choice)')].map((s) => s.value)`;
const button = (scope, text) => `[...${scope}.querySelectorAll('button')]
  .find((b) => b.textContent.includes(${JSON.stringify(text)}))`;
// Pick Date shows "at <start-day>" only once settings have loaded; until then the popup
// ignores a click on it.
const popupReady = `${button('document', 'Pick Date')}?.textContent.includes('at ')`;
const settingsTab = `[...document.querySelectorAll('[role="tab"]')]
  .find((t) => t.textContent.includes('Settings'))`;
const listTab = `[...document.querySelectorAll('[role="tab"]')]
  .find((t) => t.textContent.includes('Snoozed'))`;

// Presses Later today until the fixture closes. A click after the minute turns
// but before the popup redraws only redraws the row (Popup.tsx), so press
// again while the tab stays open.
async function snoozeLaterToday(options, popup, fixtureTabs) {
  const snoozed = `${fixtureTabs}.then((t) => t.length === 0)`;
  for (let attempt = 1; ; attempt++) {
    await popup.evaluate(`${button('document', 'Later today')}.click()`);
    try {
      await options.waitFor(snoozed, 5000);
      return;
    } catch (err) {
      if (attempt === 3 || !String(err?.message).startsWith('timed out')) throw err;
    }
  }
}


export default [
  {
    name: 'popup renders',
    async run({ manifest, open }) {
      const page = await open(manifest.action.default_popup);
      await page.waitFor(has('button[aria-label="Snoozed tabs"]'));
      await page.waitFor(popupReady);
      await page.screenshot('popup');
    },
  },
  {
    name: 'options page renders, and its tabs switch',
    async run({ manifest, open }) {
      const page = await open(manifest.options_page);
      await page.waitFor(has('[role="tablist"]'));
      await page.screenshot('options-empty');
      // Radix tabs switch on focus (automatic activation); a synthetic click
      // has no mousedown, so it would not.
      await page.evaluate(`${settingsTab}.focus()`);
      await page.waitFor(`${settingsTab}.getAttribute('aria-selected') === 'true'`);
      await page.screenshot('options-settings');
    },
  },
  {
    // The popup snoozes a real tab through the service worker, which closes it;
    // Restore in the options list reopens it.
    name: 'snooze from the popup, then restore',
    async run({ manifest, open }) {
      await withFixture(async (url) => {
        const { options, popup, fixtureTabs } = await popupInFixtureWindow(open, manifest, url);
        await snoozeLaterToday(options, popup, fixtureTabs);
        await restoreFixture(options, fixtureTabs);
      });
    },
  },
  {
    // Pick Date opens the calendar; next month moves both dropdowns one month on,
    // and picking the 15th snoozes the fixture until start-day (8:00, the
    // default, in the default system timezone) that day, listed in the options page.
    name: 'pick a date in the popup calendar, then restore',
    async run({ manifest, open }) {
      await withFixture(async (url) => {
        const { options, popup, fixtureTabs } = await popupInFixtureWindow(open, manifest, url);
        await popup.waitFor(popupReady);
        // The calendar opens in place: held at the first frame of its opening
        // animation, the dialog is already centred in the window.
        const [dx, dy, animations] = await popup.evaluate(`new Promise((resolve) => {
          ${button('document', 'Pick Date')}.click();
          const check = () => {
            const dialog = ${CAL};
            if (!dialog) return requestAnimationFrame(check);
            const running = dialog.getAnimations();
            running.forEach((a) => { a.pause(); a.currentTime = 0; });
            const r = dialog.getBoundingClientRect();
            resolve([r.left + r.width / 2 - innerWidth / 2, r.top + r.height / 2 - innerHeight / 2, running.length]);
            running.forEach((a) => a.play());
          };
          check();
        })`);
        if (!animations || Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          throw new Error(`calendar opens off centre by (${dx}, ${dy}) px over ${animations} animation(s)`);
        }
        await popup.waitFor(`${CAL}?.querySelector('table button:not([disabled])') != null`);
        // The calendar takes focus on a day, so arrow keys move through the month at once.
        await popup.waitFor(`document.activeElement?.closest('table') != null
          && ${CAL}.contains(document.activeElement)`);
        await popup.screenshot('popup-calendar');

        const [month, year] = (await popup.evaluate(calMonthYear)).map(Number);
        const next = month === 11 ? [0, year + 1] : [month + 1, year];
        await popup.evaluate(`[...${CAL}.querySelectorAll('button')]
          .find((b) => /next month/i.test(b.getAttribute('aria-label') ?? '')).click()`);
        await popup.waitFor(`${calMonthYear}.join() === ${JSON.stringify(next.join())}`);
        const popupTabId = await popup.evaluate(`chrome.tabs.getCurrent().then((t) => t.id)`);

        // Every day of a later month can be picked; the 15th is never an
        // outside day, so exactly one button has that text.
        await popup.evaluate(`[...${CAL}.querySelectorAll('table button:not([disabled])')]
          .find((b) => b.textContent.trim() === '15').click()`);
        await options.waitFor(`${fixtureTabs}.then((t) => t.length === 0)`);
        // A snooze that went through closes the popup (window.close in Popup.tsx),
        // so check from the options page that its tab is gone.
        await options.waitFor(`chrome.tabs.query({}).then((t) => !t.some((tab) => tab.id === ${popupTabId}))`);
        // The list names the day and time in the page's own locale, as SnoozedList
        // formats them (formatDay / formatTime); a later month is never Today or Tomorrow.
        const parts = await options.evaluate(`(() => {
          const at = new Date(${next[1]}, ${next[0]}, 15, 8);
          return [
            at.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
            at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true }),
          ];
        })()`);
        await options.waitFor(has('button[aria-label^="Restore "]'));
        await options.screenshot('options-snoozed');
        await restoreFixture(options, fixtureTabs, parts);
      });
    },
  },
  {
    // Screenshots only (E2E_SCREENSHOTS): the popup and both options tabs in
    // each appearance, with a snoozed tab so the list shows its colours too.
    // Picking an appearance goes through the Settings tab, as a user would;
    // the default is picked last so later runs start from it.
    name: 'each appearance, for screenshots',
    async run({ manifest, open }) {
      await withFixture(async (url) => {
        const { options, popup, fixtureTabs } = await popupInFixtureWindow(open, manifest, url);
        await snoozeLaterToday(options, popup, fixtureTabs);
        for (const [label, value] of [['Vivid', 'vivid'], ['Warm Heatmap', 'heatmap'], ['Default', 'default']]) {
          await options.evaluate(`${settingsTab}.focus()`);
          await options.waitFor(`${settingsTab}.getAttribute('aria-selected') === 'true'`);
          await options.evaluate(`${button('document', label)}.click()`);
          await options.waitFor(`chrome.storage.local.get('settings')
            .then((r) => r.settings?.appearance === ${JSON.stringify(value)})`);
          await options.waitFor(`${button('document', label)}.className.includes('border-primary')`);
          await options.screenshot(`options-settings-${value}`);
          await options.evaluate(`${listTab}.focus()`);
          await options.waitFor(has('button[aria-label^="Restore "]'));
          await options.screenshot(`options-list-${value}`);
          const page = await open(manifest.action.default_popup);
          await page.waitFor(popupReady);
          await page.screenshot(`popup-${value}`);
          await page.close();
        }
        await restoreFixture(options, fixtureTabs);
      });
    },
  },
  {
    // Due snoozes reopen on the service worker's own 1-minute popCheck alarm,
    // with no Restore click: one window group, which must reopen in a new
    // window (Options offers Restore only for groups), and one lone tab, checked
    // only for reopening: which window it lands in follows the last-focused
    // window, which headless does not fix. Both go through the `snooze` message
    // the popup sends (Popup.tsx performSnooze; the group with a groupId, as
    // Window scope does), due 20 s out: no popup control picks a time that
    // close. It polls up to 120 s for the restore. That nothing opens at or
    // before popTime is pinned by the unit test "popCheck - opens nothing at or
    // before popTime" (src/background/snoozeLogic.test.ts:222), not here.
    name: 'due snoozes reopen on the alarm, without Restore',
    timeout: 150_000,
    async run({ manifest, open }) {
      await withFixture(async (fixture) => {
        const urls = [`${fixture}?tab`, `${fixture}?group`];
        const tabsOpen = `Promise.all(${JSON.stringify(urls)}.map((url) => chrome.tabs.query({ url })))`;
        const snoozedUrls = `chrome.runtime.sendMessage({ action: 'getSnoozedTabsV2' })
          .then((r) => Object.values(r.items).map((i) => i.url).filter((u) => ${JSON.stringify(urls)}.includes(u)))`;
        const options = await open(manifest.options_page);
        await options.waitFor(has('[role="tablist"]'));
        // Counts any Restore click on this page; the scenario opens no other page.
        await options.evaluate(`window.restoreClicks = 0;
          document.addEventListener('click', (e) => {
            if (e.target.closest?.('button[aria-label^="Restore "]')) window.restoreClicks++;
          }, true)`);
        const period = await options.evaluate(`chrome.alarms.get('popCheck').then((a) => a?.periodInMinutes ?? null)`);
        if (period !== 1) throw new Error(`popCheck alarm period is ${period} min, expected 1`);
        await options.evaluate(`Promise.all(${JSON.stringify(urls)}
          .map((url) => chrome.tabs.create({ url, active: false })))`);
        await options.waitFor(`${tabsOpen}.then((ts) => ts.every((t) => t[0]?.status === 'complete'))`);

        // Taken before the snooze, so the alarm cannot have opened the group yet.
        const windowsBefore = await options.evaluate(
          `chrome.windows.getAll().then((ws) => ws.map((w) => w.id))`);

        const originalIds = await options.evaluate(`${tabsOpen}.then((ts) => ts.map(([t]) => t.id))`);

        // Due 20 s after one time sample taken before sending: no popCheck tick
        // can restore the tabs before then, whatever the alarm phase. The sends
        // and the setup checks below share that budget and must all finish
        // before popTime, which is checked after the last one, so every
        // observation predates any restore.
        const popTime = await options.evaluate(`${tabsOpen}.then((ts) => {
          const popTime = Date.now() + 20000;
          const send = ([tab], groupId) => new Promise((resolve, reject) => chrome.runtime.sendMessage({
            action: 'snooze',
            tab: { id: tab.id, url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl, index: tab.index },
            popTime,
            groupId,
          }, (r) => (r?.success ? resolve() : reject(new Error(JSON.stringify(r))))));
          return Promise.all([send(ts[0], null), send(ts[1], 'e2e-alarm-group')]).then(() => popTime);
        })`);
        const setupEnd = popTime - 1000;
        // Saved and closed (by tab ID, not URL: a tab navigated away would pass
        // a URL check), and the group is listed with its Restore button.
        await options.waitFor(`chrome.tabs.query({}).then((ts) => !ts.some((t) => ${JSON.stringify(originalIds)}.includes(t.id)))`, setupEnd - Date.now());
        await options.waitFor(`${snoozedUrls}.then((u) => u.length === 2)`, setupEnd - Date.now());
        await options.waitFor(has('button[aria-label^="Restore "]'), setupEnd - Date.now());
        if (Date.now() > setupEnd) throw new Error(`setup ran ${Date.now() - setupEnd} ms past its budget, so it may have raced the alarm`);

        // Polling timeout for the restore. The alarm is set to a 60 s period,
        // but Chrome may deliver it late, so this is a bound on the test only.
        await options.waitFor(`${tabsOpen}.then((ts) => ts.every((t) => t.length === 1))`, 120_000);
        const groupWindow = await options.evaluate(`${tabsOpen}.then((ts) => ts[1][0].windowId)`);
        if (windowsBefore.includes(groupWindow)) {
          throw new Error(`the group reopened in existing window ${groupWindow}, not a new one`);
        }
        await options.waitFor(`${snoozedUrls}.then((u) => u.length === 0)`);
        await options.waitFor(`!(${has('button[aria-label^="Restore "]')})`);
        const clicks = await options.evaluate('window.restoreClicks');
        if (clicks !== 0) throw new Error(`Restore was clicked ${clicks} time(s)`);
      });
    },
  },
];
