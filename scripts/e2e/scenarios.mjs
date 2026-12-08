// Scenarios for `pnpm e2e` (see run.mjs). Each one gets `open(path)`, which
// opens an extension page by its path in the build and returns
// { evaluate(expr), waitFor(expr, timeout?), close() }. A scenario fails if it
// throws, or if any page it opened throws an exception or logs console.error.
// Open only the extension's own pages (or fixtures you start for the run).

const rendered = "document.querySelector('#root')?.childElementCount > 0";

export default [
  {
    name: 'popup renders',
    async run({ open }) {
      const page = await open('src/popup/index.html');
      await page.waitFor(rendered);
    },
  },
  {
    name: 'options page renders',
    async run({ open }) {
      const page = await open('src/options/index.html');
      await page.waitFor(rendered);
    },
  },
];
