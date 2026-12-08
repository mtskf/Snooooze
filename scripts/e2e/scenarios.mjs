// Scenarios for `pnpm e2e` (see run.mjs). Each one gets `manifest` (the built
// manifest.json) and `open(path)`, which opens an extension page by its path in
// the build and returns { evaluate(expr), waitFor(expr, timeout?), close() }.
// A scenario fails if it throws, or if any page it opened throws an exception
// or logs console.error. Open only the extension's own pages (or fixtures you
// start for the run).

// The page declared in the manifest must be the expected one (by its <title>)
// and React must have rendered into #root.
const renders = (title) =>
  `document.title === ${JSON.stringify(title)} && document.querySelector('#root')?.childElementCount > 0`;

export default [
  {
    name: 'popup renders',
    async run({ manifest, open }) {
      const page = await open(manifest.action.default_popup);
      await page.waitFor(renders('Snooooze Popup'));
    },
  },
  {
    name: 'options page renders',
    async run({ manifest, open }) {
      const page = await open(manifest.options_page);
      await page.waitFor(renders('Snooooze Options'));
    },
  },
];
