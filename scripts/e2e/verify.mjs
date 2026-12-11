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
//   checks that every path in the built manifest and every extension-local path
//   literal in src/ is a file in that build;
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
const SHIPPED = [/^src\//, /^public\//, /^(vite\.config\.ts|package\.json|pnpm-lock\.yaml|tsconfig\.json)$/];
const matches = (patterns) => (file) => !isTest(file) && patterns.some((p) => p.test(file));

function git(...args) {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout;
}

function checkBrowserEvidence(body, head) {
  const marker = /^[\s>*-]*Browser-check:\s*`?([0-9a-f]{40}(?:[0-9a-f]{24})?)`?(.*)$/gm;
  const found = [...body.matchAll(marker)];
  // After the SHA: "<state checked>: <what was observed>", both nonblank.
  const current = found.find(([, sha, rest]) => sha === head && /^[^:]*[^\s:][^:]*:\s*\S/.test(rest.replace(/^[\s—–-]+/, '')));
  if (current) return null;
  const seen = found.map(([, sha]) => sha.slice(0, 12)).join(', ');
  return `the PR description needs "Browser-check: ${head} <state checked>: <what was observed>" for this head` +
    (seen ? ` (found only: ${seen}, stale or with no observation)` : '');
}

// Path-like strings: a relative file path with a letter-led extension. Query
// strings and fragments are dropped, so `index.html?x` means `index.html`.
const localPath = (value) => {
  const path = value.split(/[?#]/)[0].replace(/^\.?\//, '');
  return /^[\w./-]+\.[a-z][a-z0-9]*$/i.test(path) ? path : null;
};

function manifestPaths(manifest) {
  const paths = [];
  const walk = (v) => {
    if (typeof v === 'string') { const p = localPath(v); if (p) paths.push(p); }
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(manifest);
  if (manifest.default_locale) paths.push(`_locales/${manifest.default_locale}/messages.json`);
  return paths;
}

function sourcePaths(tree, head) {
  const files = git('ls-tree', '-r', '-z', '--name-only', head, '--', 'src').split('\0')
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !isTest(f));
  const literal = /['"`]((?:src|assets|_locales)\/[^'"`\s?#]+)/g;
  return files.flatMap((f) => [...readFileSync(join(tree, f), 'utf8').matchAll(literal)]
    .map(([, p]) => localPath(p)).filter(Boolean).map((p) => ({ p, from: f })));
}

function checkBuild(head) {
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
  return checkBuild(head);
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
