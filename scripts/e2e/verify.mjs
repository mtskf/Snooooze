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
//   checks that every manifest path manifestPaths reads and every runtime
//   path in src/ (getURL / iconUrl arguments, read with TypeScript) is a file
//   in that build. A change to
//   package.json or pnpm-lock.yaml first needs the installed dependencies to be
//   the head's lockfile;
// - anything else (tests, Markdown, files under other directories) passes at once.
// Unit tests and typecheck run where they always have; this does not run them.
// It builds with the worktree's node_modules and leaves the worktree as it was.
// The failure reason is the last line printed.
// No new dependencies: Node built-ins, plus the repo's own TypeScript to read src/.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';

const BUILD_TIMEOUT_MS = 120_000;

// Unit tests live in src/ only; public/ is copied into the build as is, whatever the name.
const isTest = (file) => file.startsWith('src/') && (/\.test\.[cm]?[jt]sx?$/.test(file) || file.startsWith('src/test/'));
// What the user sees in the popup or options page.
const BROWSER = [/^src\/(popup|options|components|assets)\//, /^src\/index\.css$/, /^public\//];
// Everything that ends up in, or decides, the build: src/, public/, and every
// root-level file except Markdown. Vite and its plugins find root files on
// their own (configs, .env*, .browserslistrc, tsconfig variants), so the root
// is taken whole rather than by name.
const DEPENDENCIES = /^(package\.json|pnpm-lock\.yaml)$/;
const SHIPPED = [/^src\//, /^public\//, /^(?![^/]*\.md$)[^/]+$/i];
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
const relative = (value) => value.split(/[?#]/)[0].replace(/^\.?\/+/, '');

// The manifest fields that name a file in the extension, by key, so metadata
// such as version_name is never mistaken for a path. Admission checks only
// the paths read here, not every resource path in the built manifest. Globs, which only
// web_accessible_resources allows, are not checked.
function manifestPaths(manifest) {
  const paths = [];
  const add = (v) => {
    if (typeof v === 'string') paths.push(relative(v));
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
  for (const h of manifest.file_handlers ?? []) add(h.action);
  for (const i of manifest.input_components ?? []) { add(i.input_view); add(i.options_page); }
  for (const w of manifest.web_accessible_resources ?? []) {
    add([typeof w === 'string' ? w : w.resources].flat().filter((r) => typeof r !== 'string' || !relative(r).includes('*')));
  }
  if (manifest.default_locale) paths.push(`_locales/${manifest.default_locale}/messages.json`);
  return paths;
}

// Runtime paths in src/: the first argument of every getURL(...) call and
// every `iconUrl` property, when it is a string, a template whose parts are
// all resolvable (`${OPTIONS_PAGE_PATH}?welcome`), or a const binding whose
// initialiser is one of those, followed through imports. TypeScript (already a
// devDependency) parses the files and resolves the bindings, so formatting,
// type annotations and aliases (`@/...` via the head's tsconfig) do not matter.
//
// Frozen scope. The forms recognised are exactly:
//   - callee: `getURL(…)`, `x.getURL(…)`, `x['getURL'](…)`, `x[NAME](…)`;
//   - property: `iconUrl: …`, `'iconUrl': …`, `[NAME]: …`, shorthand `{ iconUrl }`;
//   - value: a string or no-substitution template, a template whose parts all
//     resolve, or a `const` with such an initialiser, through imports and
//     `as` / `satisfies` / parentheses / type assertions.
// A computed key or element access (`NAME` above) is read by its value under
// the same rules, never by its spelling; a written name keeps its spelling.
// An absolute URL (`scheme:` or `//`) is not an extension path and is skipped.
// Anything else (a function parameter, a call result, a `let`, an object
// member such as `PATHS.options`, spread, a value built at runtime) is
// not read and not checked.
// The input classes are frozen too. A path (from here or the manifest) is
// checked as this repo writes it: a plain file name, less a leading `/`,
// `?query` and `#fragment`, against a build from committed regular files.
// Out of scope: committed symlinks (where they point), percent-encoded paths
// (F6: no URL decoding), symlinked intermediate output directories, links a
// build plugin makes (past the containment check), and a link through
// node_modules (F2). The manifest keys checked are exactly the ones
// manifestPaths reads; any other key is out of scope. These are
// deliberate scope decisions, reopened only when a concrete Snooooze build
// input needs one. This is a floor against a dangling path, not a complete
// static analysis: neither list grows further, and a request to cover another
// syntax form or input class is out of scope for this verifier.
// Module specifiers and strings not passed there are never paths.
function sourcePaths(tree, head) {
  const ts = createRequire(join(tree, 'noop.js'))('typescript');
  const files = git('ls-tree', '-r', '-z', '--name-only', head, '--', 'src').split('\0')
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f) && !isTest(f));
  const config = join(tree, 'tsconfig.json');
  const parsed = existsSync(config)
    ? ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, ts.sys, tree).options
    : { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.Preserve };
  const program = ts.createProgram(files.map((f) => join(tree, f)),
    { ...parsed, allowJs: true, checkJs: false, noEmit: true, noLib: true, types: [], skipLibCheck: true });
  const checker = program.getTypeChecker();
  const unwrap = (n) => (ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isParenthesizedExpression(n)
    || ts.isTypeAssertionExpression(n) ? unwrap(n.expression) : n);
  const valueOfSymbol = (sym, seen) => {
    if (!sym) return null;
    if (sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
    const decl = sym.valueDeclaration;
    if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer || seen.has(decl)) return null;
    if (!(ts.getCombinedNodeFlags(decl) & ts.NodeFlags.Const)) return null;
    return value(decl.initializer, new Set(seen).add(decl));
  };
  const value = (node, seen = new Set()) => {
    const n = unwrap(node);
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
    if (ts.isTemplateExpression(n)) {
      let text = n.head.text;
      for (const span of n.templateSpans) {
        const part = value(span.expression, seen);
        if (part === null) return null;
        text += part + span.literal.text;
      }
      return text;
    }
    if (ts.isIdentifier(n)) return valueOfSymbol(checker.getSymbolAtLocation(n), seen);
    return null;
  };
  // A property or callee name. A written name keeps its spelling (`getURL`,
  // `iconUrl`, `'iconUrl'`); a computed key or element access is its value.
  const nameOf = (n) => {
    if (!n) return null;
    if (ts.isComputedPropertyName(n)) return value(n.expression);
    return ts.isIdentifier(n) || ts.isPrivateIdentifier(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)
      ? n.text : null;
  };
  const calleeName = (e) => (ts.isPropertyAccessExpression(e) ? nameOf(e.name)
    : ts.isElementAccessExpression(e) ? value(e.argumentExpression) : nameOf(e));
  const found = [];
  for (const f of files) {
    const visit = (node) => {
      let v = null;
      if (ts.isCallExpression(node) && node.arguments.length) {
        if (calleeName(unwrap(node.expression)) === 'getURL') v = value(node.arguments[0]);
      } else if (ts.isPropertyAssignment(node) && nameOf(node.name) === 'iconUrl') {
        v = value(node.initializer);
      } else if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'iconUrl') {
        v = valueOfSymbol(checker.getShorthandAssignmentValueSymbol(node), new Set());
      }
      if (v && !/^[a-z][\w+.-]*:|^\/\//i.test(v)) found.push({ p: relative(v), from: f });
      ts.forEachChild(node, visit);
    };
    visit(program.getSourceFile(join(tree, f)));
  }
  return found;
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
    // A file in the build: spelled exactly as on disk, since a case-insensitive
    // disk would otherwise pass `Icon.png` for `icon.png`, which a
    // case-sensitive install does not load (the directory's true-case real
    // path must be the path as written, and the leaf must be one of its
    // entries); then inside the real output root once symlinks are resolved
    // (Vite copies public/ symlinks as files, but a build plugin can still
    // leave a link in the output).
    const root = realpathSync.native(out);
    const inBuild = (p) => {
      const file = resolve(root, p);
      const dir = dirname(file);
      if (!existsSync(file) || realpathSync.native(dir) !== dir || !readdirSync(dir).includes(basename(file))) return false;
      const real = realpathSync(file);
      return real.startsWith(`${root}${sep}`) && statSync(real).isFile();
    };
    if (!inBuild('manifest.json')) return 'build has no manifest.json';
    const wanted = [
      ...manifestPaths(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))).map((p) => ({ p, from: 'manifest.json' })),
      ...sourcePaths(tree, head),
    ];
    const missing = wanted.filter(({ p }) => !inBuild(p));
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
