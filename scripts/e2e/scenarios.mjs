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

// The page the manifest declares must render that page's own UI: a control
// only it has, so loading the other page or bundle fails.
const has = (selector) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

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
];
