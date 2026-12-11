// Review admission check, declared as `verify:` in CLAUDE.md's skill-paths block.
// The review runner calls it from the worktree root, before any reviewer sees
// the head, as
//   node scripts/e2e/verify.mjs <base> <head> <PR-description-file>
// and a nonzero exit stops the review. From the diff base..head it decides
// which of the CLAUDE.md "E2E check before merge" checks the change needs:
// - a change to a BROWSER path (the automatic floor, not the whole rule) needs
//   a line `Browser-check: <full head SHA> <state checked>: <what was observed>`
//   in the PR description, for this exact head;
// - a change to a SHIPPED path builds the head's committed tree (git archive,
//   so untracked or edited worktree files cannot fill a gap) in a temp dir and
//   checks that every resource path in the built manifest and every
//   extension-local path literal in src/ is a file in that build. A change to
//   package.json or pnpm-lock.yaml first needs the installed dependencies to be
//   the head's lockfile;
// - anything else (tests, docs, scripts) passes at once.
// Unit tests and typecheck run where they always have; this does not run them.
// It builds with the worktree's node_modules and leaves the worktree as it was.
// The failure reason is the last line printed.
// No dependencies: Node built-ins only.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const BUILD_TIMEOUT_MS = 120_000;

const isTest = (file) => /\.test\.[cm]?[jt]sx?$/.test(file) || file.startsWith('src/test/');
// What the user sees in the popup or options page.
const BROWSER = [/^src\/(popup|options|components|assets)\//, /^src\/index\.css$/, /^public\//];
// Everything that ends up in, or decides, the build.
// Root build config includes the files Vite finds on its own (postcss.config.*,
// .postcssrc*, .browserslistrc, .env*), not only the ones it is pointed at.
const DEPENDENCIES = /^(package\.json|pnpm-lock\.yaml)$/;
const SHIPPED = [/^src\//, /^public\//, DEPENDENCIES, /^[^/]+\.config\.[cm]?[jt]s$/, /^tsconfig(\.[\w-]+)?\.json$/,
  /^\.postcssrc/, /^\.browserslistrc$/, /^\.env(\.|$)/];
const matches = (patterns) => (file) => !isTest(file) && patterns.some((p) => p.test(file));

function git(...args) {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout;
}

function checkBrowserEvidence(body, head) {
  // One physical line; the SHA (optionally in backticks) is followed by a space or tab.
  const marker = /^[ \t>*-]*Browser-check:[ \t]*`?([0-9a-f]{40}(?:[0-9a-f]{24})?)`?([ \t].*)$/gm;
  const found = [...body.matchAll(marker)];
  // After the SHA: "<state checked>: <what was observed>", both nonblank.
  const current = found.find(([, sha, rest]) => sha === head && /^[^:]*[^\s:][^:]*:\s*\S/.test(rest.replace(/^[\s—–-]+/, '')));
  if (current) return null;
  const seen = found.map(([, sha]) => sha.slice(0, 12)).join(', ');
  return `the PR description needs "Browser-check: ${head} <state checked>: <what was observed>" for this head` +
    (seen ? ` (found only: ${seen}, stale or with no observation)` : '');
}

// A path relative to the build root; query strings and fragments are dropped,
// so `index.html?x` means `index.html`.
const relative = (value) => value.split(/[?#]/)[0].replace(/^\.?\//, '');

// The manifest fields that name a file in the extension, by key, so metadata
// such as version_name is never mistaken for a path. Globs are not checked.
function manifestPaths(manifest) {
  const paths = [];
  const add = (v) => {
    if (typeof v === 'string') { if (!v.includes('*')) paths.push(relative(v)); }
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === 'object') Object.values(v).forEach(add);
  };
  const { action, browser_action: browserAction, page_action: pageAction, background, options_ui: optionsUi } = manifest;
  add(manifest.icons);
  for (const a of [action, browserAction, pageAction]) { add(a?.default_icon); add(a?.default_popup); }
  add(background?.service_worker); add(background?.page); add(background?.scripts);
  add(manifest.options_page); add(optionsUi?.page);
  add(manifest.devtools_page); add(manifest.side_panel?.default_path);
  add(manifest.chrome_url_overrides); add(manifest.sandbox?.pages); add(manifest.storage?.managed_schema);
  for (const r of manifest.declarative_net_request?.rule_resources ?? []) add(r.path);
  for (const c of manifest.content_scripts ?? []) { add(c.js); add(c.css); }
  for (const w of manifest.web_accessible_resources ?? []) add(typeof w === 'string' ? w : w.resources);
  if (manifest.default_locale) paths.push(`_locales/${manifest.default_locale}/messages.json`);
  return paths;
}

// Extension-local path literals in src/ (runtime.getURL and iconUrl take these,
// usually through a constant): a whole string literal, optionally led by one
// `/`, ending in a file extension, ignoring a `?query` or `#fragment`. It
// counts when it names a directory (`assets/help.txt`, `/assets/icon.png`) or
// has a resource extension (`icon.png`). Relative imports (`./x.css`,
// `../assets/logo.svg`), `//host` and scheme URLs are not matched.
const PATH_LITERAL = /['"`](\/?[\w-][\w./-]*\.[a-z][a-z0-9]*)(?:[?#][^'"`\s]*)?['"`]/gi;
const RESOURCE_EXT = /\.(html|png|svg|jpe?g|gif|webp|ico|json|js|css)$/i;
const isResourcePath = (p) => relative(p).includes('/') || RESOURCE_EXT.test(p);

function sourcePaths(tree, head) {
  const files = git('ls-tree', '-r', '-z', '--name-only', head, '--', 'src').split('\0')
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !isTest(f));
  return files.flatMap((f) => [...readFileSync(join(tree, f), 'utf8').matchAll(PATH_LITERAL)]
    .map(([, p]) => p).filter(isResourcePath).map((p) => ({ p: relative(p), from: f })));
}

// The build links the worktree's node_modules. When the change is to the
// dependencies, that install must be the head's: the head's package.json must
// be satisfied by its pnpm-lock.yaml (pnpm's own frozen check, offline, writing
// nothing but into the temp tree), and that lockfile must be the one installed
// (pnpm keeps a copy in node_modules/.pnpm/lock.yaml).
function checkInstalledDependencies(tree) {
  const installed = resolve('node_modules/.pnpm/lock.yaml');
  const wanted = join(tree, 'pnpm-lock.yaml');
  if (!existsSync(wanted)) return 'the head has no pnpm-lock.yaml to build its dependencies from';
  const headLock = readFileSync(wanted, 'utf8');
  const frozen = spawnSync('pnpm', ['install', '--frozen-lockfile', '--lockfile-only', '--offline', '--ignore-scripts'],
    { cwd: tree, encoding: 'utf8', timeout: BUILD_TIMEOUT_MS, killSignal: 'SIGKILL' });
  if (frozen.status !== 0) {
    const why = `${frozen.stdout ?? ''}${frozen.stderr ?? ''}`.trim().split('\n').slice(-3).join(' ') || frozen.error?.message || '';
    return `the head's package.json does not match its pnpm-lock.yaml (pnpm install --frozen-lockfile): ${why}`;
  }
  if (!existsSync(installed) || readFileSync(installed, 'utf8') !== headLock) {
    return "the installed dependencies are not the head's pnpm-lock.yaml: reinstall in this worktree (pnpm install --frozen-lockfile) and rerun";
  }
  return null;
}

function checkBuild(head, dependenciesChanged) {
  const vite = resolve('node_modules/vite/bin/vite.js');
  if (!existsSync(vite)) return `cannot build: ${vite} is missing (dependencies are not installed in this worktree)`;
  const tmp = mkdtempSync(join(tmpdir(), 'snooooze-verify-'));
  const tree = join(tmp, 'tree');
  const out = join(tmp, 'out');
  try {
    const tar = join(tmp, 'head.tar');
    git('archive', '--format=tar', '-o', tar, head);
    mkdirSync(tree);
    const untar = spawnSync('tar', ['-xf', tar, '-C', tree], { encoding: 'utf8' });
    if (untar.status !== 0) return `cannot unpack ${head}: ${(untar.stderr || untar.error?.message || '').trim()}`;
    if (dependenciesChanged) {
      const stale = checkInstalledDependencies(tree);
      if (stale) return stale;
    }
    symlinkSync(resolve('node_modules'), join(tree, 'node_modules'));
    const build = spawnSync(process.execPath, [vite, 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'],
      { cwd: tree, stdio: ['ignore', 'inherit', 'inherit'], timeout: BUILD_TIMEOUT_MS, killSignal: 'SIGKILL' });
    if (build.error?.code === 'ETIMEDOUT') return `build did not finish in ${BUILD_TIMEOUT_MS} ms`;
    if (build.status !== 0) return 'build failed';
    const manifestFile = join(out, 'manifest.json');
    if (!existsSync(manifestFile)) return 'build has no manifest.json';
    const wanted = [
      ...manifestPaths(JSON.parse(readFileSync(manifestFile, 'utf8'))).map((p) => ({ p, from: 'manifest.json' })),
      ...sourcePaths(tree, head),
    ];
    const missing = wanted.filter(({ p }) => !(existsSync(join(out, p)) && statSync(join(out, p)).isFile()));
    if (missing.length) return `not in the build: ${missing.map(({ p, from }) => `${p} (from ${from})`).join(', ')}`;
    console.error(`build ok: ${wanted.length} paths resolve`);
    return null;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function main([base, head, bodyFile]) {
  if (!base || !head || !bodyFile) return 'usage: verify.mjs <base> <head> <PR-description-file>';
  const changed = git('diff', '--name-only', '--no-renames', '-z', base, head).split('\0').filter(Boolean);
  const browser = changed.filter(matches(BROWSER));
  const shipped = changed.filter(matches(SHIPPED));
  if (!shipped.length) {
    console.error('verify: no shipped path changed; no E2E evidence needed');
    return null;
  }
  if (browser.length) {
    console.error(`verify: browser-sensitive: ${browser.join(', ')}`);
    const missing = checkBrowserEvidence(readFileSync(bodyFile, 'utf8'), head);
    if (missing) return missing;
  }
  console.error(`verify: building ${head} for: ${shipped.join(', ')}`);
  return checkBuild(head, shipped.some((f) => DEPENDENCIES.test(f)));
}

let failure;
try {
  failure = main(process.argv.slice(2));
} catch (err) {
  failure = err instanceof Error ? err.message : String(err);
}
if (failure) {
  console.error(`VERIFY FAIL: ${failure}`);
  process.exit(1);
}
console.error('VERIFY PASS');
