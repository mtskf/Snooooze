// Runs verify.mjs as the review runner does (`<base> <head> <PR-description-file>`,
// from the worktree root) against a throwaway git repo holding a tiny
// extension. Its node_modules links to this checkout's, so the real Vite builds it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
// VERIFY_UNDER_TEST runs this suite against another copy of the verifier
// (an older revision or a mutation), to show which tests it turns red.
const verifier = process.env.VERIFY_UNDER_TEST ?? join(here, 'verify.mjs');
const nodeModules = resolve(here, '../../node_modules');
const installedLock = () => readFileSync(join(nodeModules, '.pnpm', 'lock.yaml'), 'utf8');
const realPackageJson = () => readFileSync(resolve(here, '../../package.json'), 'utf8');

let repo;
let base;

// Inherited GIT_* variables (GIT_DIR, GIT_INDEX_FILE, ... from a hook or a
// worktree) would point git, here and in the verifier, at another repository.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));

const git = (...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo, encoding: 'utf8', env });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

function put(files) {
  // A null text deletes the file.
  for (const [path, text] of Object.entries(files)) {
    if (text === null) { rmSync(join(repo, path)); continue; }
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
}

function commit(files) {
  put(files);
  git('add', '-A');
  git('commit', '-qm', 'change');
  return git('rev-parse', 'HEAD');
}

function verify(head, body = '') {
  const bodyFile = join(repo, '..', 'body.md');
  writeFileSync(bodyFile, body);
  const r = spawnSync(process.execPath, [verifier, base, head, bodyFile], { cwd: repo, encoding: 'utf8', env });
  return { status: r.status, out: r.stdout + r.stderr };
}

const manifest = (extra) => JSON.stringify({
  manifest_version: 3, name: 't', version: '1.0',
  icons: { 16: 'icon.png' }, action: { default_popup: 'index.html' }, ...extra,
});

const marker = (sha) => `## Test plan\n- Browser-check: ${sha} — popup opened: renders the list, no console errors\n`;

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'snooooze-verify-test-'));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  git('init', '-q');
  symlinkSync(nodeModules, join(repo, 'node_modules'));
  put({
    '.gitignore': 'node_modules\n',
    'README.md': 'fixture\n',
    'index.html': '<!doctype html><script type="module" src="./src/popup/main.js"></script>\n',
    'src/popup/main.js': "import './style.css';\ndocument.title = 'popup';\n",
    'src/popup/style.css': 'body { color: red; }\n',
    'public/icon.png': 'png\n',
    'public/manifest.json': JSON.stringify({
      manifest_version: 3, name: 't', version: '1.0',
      icons: { 16: 'icon.png' }, action: { default_popup: 'index.html' },
    }),
  });
  git('add', '-A');
  git('commit', '-qm', 'base');
  base = git('rev-parse', 'HEAD');
});

afterEach(() => rmSync(dirname(repo), { recursive: true, force: true }));

describe('verify.mjs admission', () => {
  it('passes a change to no shipped path without building or a marker', () => {
    const head = commit({ 'README.md': 'docs only\n', 'src/popup/main.test.js': 'test\n' });
    const { status, out } = verify(head);
    expect(out).toContain('no shipped path changed');
    expect(status).toBe(0);
  });

  it('fails a browser-sensitive change with no Browser-check', () => {
    const head = commit({ 'src/popup/main.js': "document.title = 'new';\n" });
    const { status, out } = verify(head, '## Test plan\n- unit tests pass\n');
    expect(out).toMatch(/VERIFY FAIL: .*Browser-check/);
    expect(status).toBe(1);
  });

  it.each(['src/popup/a.js', 'src/options/a.js', 'src/components/a.js', 'src/assets/a.svg', 'src/index.css', 'public/a.txt'])(
    'fails a change to browser-sensitive %s with no Browser-check', (path) => {
      const head = commit({ [path]: 'x\n' });
      const { status, out } = verify(head);
      expect(out).toMatch(/VERIFY FAIL: .*Browser-check/);
      expect(status).toBe(1);
    });

  it('fails a browser-sensitive change whose Browser-check is for another head', () => {
    const head = commit({ 'src/popup/main.js': "document.title = 'new';\n" });
    const { status, out } = verify(head, marker(base));
    expect(out).toMatch(/VERIFY FAIL: .*Browser-check/);
    expect(status).toBe(1);
  });

  it('fails a Browser-check for this head that records no observation', () => {
    const head = commit({ 'src/popup/main.js': "document.title = 'new';\n" });
    const { status, out } = verify(head, `Browser-check: ${head}\n`);
    expect(out).toMatch(/VERIFY FAIL: .*Browser-check/);
    expect(status).toBe(1);
  });

  it('fails a Browser-check for this head without the "<state checked>: <observed>" shape', () => {
    const head = commit({ 'src/popup/main.js': "document.title = 'new';\n" });
    for (const rest of ['popup', 'TODO', ': renders the list', 'popup opened:']) {
      const { status, out } = verify(head, `Browser-check: ${head} ${rest}\n`);
      expect(out, rest).toMatch(/VERIFY FAIL: .*Browser-check/);
      expect(status, rest).toBe(1);
    }
  });

  it('passes a browser-sensitive change with a Browser-check for this head and a good build', () => {
    const head = commit({ 'src/popup/main.js': "document.title = 'new';\n" });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('fails when the head does not build', () => {
    const head = commit({ 'src/popup/main.js': "import './missing.js';\n" });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('VERIFY FAIL: build failed');
    expect(status).toBe(1);
  });

  it('builds the committed head, not the worktree', () => {
    const head = commit({ 'src/popup/main.js': "document.title = 'new';\n" });
    commit({ 'src/popup/main.js': "import './missing.js';\n" });
    expect(verify(head, marker(head)).out).toContain('build ok');
    git('checkout', '-q', head);
    put({ 'src/popup/main.js': "import './missing.js';\n" });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('fails when a manifest path exists only as an untracked file', () => {
    const head = commit({ 'public/manifest.json': JSON.stringify({
      manifest_version: 3, name: 't', version: '1.0',
      icons: { 16: 'icon.png', 32: 'icon32.png' }, action: { default_popup: 'index.html' },
    }) });
    put({ 'public/icon32.png': 'png\n' });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('VERIFY FAIL: not in the build: icon32.png (from manifest.json)');
    expect(status).toBe(1);
  });

  it('fails when a manifest path is not in the build', () => {
    const head = commit({ 'public/icon.png': null });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('VERIFY FAIL: not in the build: icon.png (from manifest.json)');
    expect(status).toBe(1);
  });

  // Runtime paths are what src/ passes to runtime.getURL or iconUrl, as a
  // literal, a const, or a template led by a const.
  const sw = (code) => ({ 'src/background/sw.js': code });

  it('fails when a runtime path in src/ is not in the build', () => {
    const head = commit(sw("chrome.runtime.getURL('src/options/index.html');\n"));
    const { status, out } = verify(head);
    expect(out).toContain('VERIFY FAIL: not in the build: src/options/index.html (from src/background/sw.js)');
    expect(status).toBe(1);
  });

  it('resolves a const passed to getURL, with a query or fragment, whatever its prefix', () => {
    for (const page of ['options/index.html', 'options/index.html?welcome', 'options/index.html#settings']) {
      const head = commit({
        'src/utils/constants.js': `export const OPTIONS_PAGE_PATH = '${page}';\n`,
        ...sw("import { OPTIONS_PAGE_PATH } from '../utils/constants.js';\nchrome.runtime.getURL(`${OPTIONS_PAGE_PATH}?welcome`);\n"),
      });
      const { status, out } = verify(head);
      expect(out, page).toContain('VERIFY FAIL: not in the build: options/index.html (from src/background/sw.js)');
      expect(status, page).toBe(1);
      // The normalized path (no prefix, query or fragment) is what must exist.
      const present = commit({ 'public/options/index.html': 'x\n' });
      const ok = verify(present, marker(present));
      expect(ok.out, page).toContain('build ok');
      expect(ok.status, page).toBe(0);
      commit({ 'public/options/index.html': null });
    }
  }, 30_000); // six real builds; the 5 s default fits two

  it.each([
    ["chrome.runtime.getURL('/assets/icon128.png');", 'assets/icon128.png'],
    ["const HELP = '/help.txt';\nchrome.runtime.getURL(HELP);", 'help.txt'],
    ["chrome.notifications.create({ iconUrl: 'assets/help page.html' });", 'assets/help page.html'],
    ["chrome.runtime.getURL('assets/trailing.png',);", 'assets/trailing.png'],
    ["/** @type {string} */\nconst TYPED = 'assets/typed.png';\nchrome.runtime.getURL(TYPED);", 'assets/typed.png'],
    ["const iconUrl = 'assets/short.png';\nchrome.notifications.create({ iconUrl });", 'assets/short.png'],
    ["chrome.runtime['getURL']('assets/bracket.png');", 'assets/bracket.png'],
    ["chrome.notifications.create({ 'iconUrl': 'assets/quoted.png' });", 'assets/quoted.png'],
    // A computed key or element access is read by its value, not its spelling.
    ["const KEY = 'iconUrl';\nchrome.notifications.create({ [KEY]: 'assets/computed.png' });", 'assets/computed.png'],
    ["const METHOD = 'getURL';\nchrome.runtime[METHOD]('assets/element.png');", 'assets/element.png'],
  ])('checks the runtime path in %s, missing and present', (code, want) => {
    const missing = commit(sw(`${code}\n`));
    const r = verify(missing);
    expect(r.out).toContain(`VERIFY FAIL: not in the build: ${want} (from src/background/sw.js)`);
    expect(r.status).toBe(1);
    const present = commit({ [`public/${want}`]: 'x\n' });
    const ok = verify(present, marker(present));
    expect(ok.out).toContain('build ok');
    expect(ok.status).toBe(0);
  });

  it('does not take a computed key or element access spelled iconUrl / getURL but holding another name for a runtime path', () => {
    const head = commit(sw([
      "const iconUrl = 'title';\nchrome.notifications.create({ [iconUrl]: 'assets/not-an-icon.png' });",
      "const getURL = 'getManifest';\nchrome.runtime[getURL]('assets/not-a-url.png');",
    ].join('\n')));
    const { status, out } = verify(head);
    expect(out).not.toContain('assets/not-an-icon.png');
    expect(out).not.toContain('assets/not-a-url.png');
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('resolves a typed const exported from a .ts module through its import binding', () => {
    const files = {
      // The `@/` alias comes from the head's tsconfig, as Popup.tsx imports it.
      'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }),
      'src/utils/constants.ts': "export const PAGE: string = 'assets/ts-typed.png' as const;\nconst UNRELATED = 'assets/other.png';\n",
      'src/background/sw.ts': "import { PAGE } from '@/utils/constants';\nchrome.runtime.getURL(PAGE);\n",
    };
    const missing = commit(files);
    const r = verify(missing);
    expect(r.out).toContain('VERIFY FAIL: not in the build: assets/ts-typed.png (from src/background/sw.ts)');
    expect(r.out).not.toContain('assets/other.png');
    expect(r.status).toBe(1);
    const present = commit({ 'public/assets/ts-typed.png': 'x\n' });
    expect(verify(present, marker(present)).status).toBe(0);
  });

  it('does not take a bundled package subpath import or an unused string for a runtime path', () => {
    const head = commit({
      'src/popup/main.js': "import { renderToString } from 'react-dom/server.browser';\ndocument.title = typeof renderToString;\n",
      ...sw("export const n = 'assets/not-a-resource.txt';\n"),
    });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('fails when a manifest path points outside the build output', () => {
    const head = commit({ 'public/manifest.json': manifest({ icons: { 16: '../tree/public/icon.png' } }) });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('VERIFY FAIL: not in the build: ../tree/public/icon.png (from manifest.json)');
    expect(status).toBe(1);
  });

  it('builds a public/ symlink as the file it points to, and fails a dangling one', () => {
    commit({ 'public/manifest.json': manifest({ icons: { 16: 'icon.png', 32: 'link.png' } }), 'outside.png': 'png\n' });
    symlinkSync('../outside.png', join(repo, 'public', 'link.png'));
    const head = commit({});
    expect(git('ls-tree', head, 'public/link.png')).toMatch(/^120000 /);
    const ok = verify(head, marker(head));
    expect(ok.out).toContain('build ok');
    expect(ok.status).toBe(0);
    rmSync(join(repo, 'public', 'link.png'));
    symlinkSync('../no-such.png', join(repo, 'public', 'link.png'));
    const dangling = commit({});
    const r = verify(dangling, marker(dangling));
    expect(r.out).toContain('VERIFY FAIL: build failed');
    expect(r.status).toBe(1);
  });

  it('rejects an output symlink a build plugin points outside the output, and accepts one inside it', () => {
    // The plugin links <out>/link.png to TARGET after the bundle is written.
    const config = (target) => `import { symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
let out;
export default { plugins: [{ name: 'link', configResolved(c) { out = resolve(c.root, c.build.outDir); },
  closeBundle() { symlinkSync(${target}, resolve(out, 'link.png')); } }] };
`;
    commit({ 'public/manifest.json': manifest({ icons: { 16: 'icon.png', 32: 'link.png' } }), 'outside.png': 'png\n' });
    const outside = commit({ 'vite.config.mjs': config("resolve(process.cwd(), 'outside.png')") });
    const r = verify(outside, marker(outside));
    expect(r.out).toContain('VERIFY FAIL: not in the build: link.png (from manifest.json)');
    expect(r.status).toBe(1);
    const inside = commit({ 'vite.config.mjs': config("'icon.png'") });
    const ok = verify(inside, marker(inside));
    expect(ok.out).toContain('build ok');
    expect(ok.status).toBe(0);
  });

  it('fails a manifest path that matches a built file or directory only when case is ignored', () => {
    const head = commit({ 'public/img/a.png': 'png\n', 'public/manifest.json': manifest({ icons: { 16: 'Icon.png', 32: 'IMG/a.png' } }) });
    const r = verify(head, marker(head));
    expect(r.out).toContain('VERIFY FAIL: not in the build: Icon.png (from manifest.json), IMG/a.png (from manifest.json)');
    expect(r.status).toBe(1);
  });

  it('checks a manifest page whose query holds an asterisk, and skips only a web-accessible glob', () => {
    const missing = commit({ 'public/manifest.json': manifest({
      options_page: 'opts.html?q=*',
      web_accessible_resources: [{ resources: ['assets/*.png'], matches: ['<all_urls>'] }],
    }) });
    const r = verify(missing, marker(missing));
    expect(r.out).toContain('VERIFY FAIL: not in the build: opts.html (from manifest.json)');
    expect(r.status).toBe(1);
    const present = commit({ 'public/opts.html': 'x\n' });
    const ok = verify(present, marker(present));
    expect(ok.out).toContain('build ok');
    expect(ok.status).toBe(0);
  });

  it('treats a .test.js file under public/ as shipped and browser-sensitive', () => {
    base = commit({
      'public/content.test.js': 'console.log(1);\n',
      'public/manifest.json': manifest({ content_scripts: [{ matches: ['<all_urls>'], js: ['content.test.js'] }] }),
    });
    const head = commit({ 'public/content.test.js': null });
    expect(verify(head).out).toMatch(/VERIFY FAIL: .*Browser-check/);
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('VERIFY FAIL: not in the build: content.test.js (from manifest.json)');
    expect(status).toBe(1);
  });

  it('checks a storage.managed_schema file', () => {
    const missing = commit({ 'public/manifest.json': manifest({ storage: { managed_schema: 'schema.json' } }) });
    expect(verify(missing, marker(missing)).out).toContain('VERIFY FAIL: not in the build: schema.json (from manifest.json)');
    const present = commit({ 'public/schema.json': '{}\n' });
    const { status, out } = verify(present, marker(present));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('checks declarative_net_request rulesets', () => {
    const rules = { declarative_net_request: { rule_resources: [{ id: 'r', enabled: true, path: 'rules.json' }] } };
    const missing = commit({ 'public/manifest.json': manifest(rules) });
    expect(verify(missing, marker(missing)).out).toContain('VERIFY FAIL: not in the build: rules.json (from manifest.json)');
    const present = commit({ 'public/rules.json': '[]\n' });
    const { status, out } = verify(present, marker(present));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('checks a file_handlers action page', () => {
    const handlers = { file_handlers: [{ action: 'open.html', name: 'x', accept: { 'text/plain': ['.txt'] } }] };
    const missing = commit({ 'public/manifest.json': manifest(handlers) });
    expect(verify(missing, marker(missing)).out).toContain('VERIFY FAIL: not in the build: open.html (from manifest.json)');
    const present = commit({ 'public/open.html': 'x\n' });
    const { status, out } = verify(present, marker(present));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('checks input_components pages', () => {
    const ime = { input_components: [{ name: 'x', type: 'ime', id: 'x', input_view: 'view.html', options_page: 'ime.html' }] };
    const missing = commit({ 'public/manifest.json': manifest(ime) });
    expect(verify(missing, marker(missing)).out).toContain('VERIFY FAIL: not in the build: view.html (from manifest.json), ime.html (from manifest.json)');
    const present = commit({ 'public/view.html': 'x\n', 'public/ime.html': 'x\n' });
    const { status, out } = verify(present, marker(present));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('does not treat manifest metadata with dots as a path', () => {
    const head = commit({ 'public/manifest.json': manifest({ version_name: '0.3.7.rc1', homepage_url: 'https://example.com/a.html' }) });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('fails when a manifest resource whose name has a space is not in the build', () => {
    const head = commit({ 'public/manifest.json': manifest({ icons: { 16: 'icon.png', 32: 'new icon.png' } }) });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('VERIFY FAIL: not in the build: new icon.png (from manifest.json)');
    expect(status).toBe(1);
  });

  it('fails when the default locale has no messages file', () => {
    const head = commit({ 'public/manifest.json': manifest({ default_locale: 'en' }) });
    const { status, out } = verify(head, marker(head));
    expect(out).toContain('VERIFY FAIL: not in the build: _locales/en/messages.json (from manifest.json)');
    expect(status).toBe(1);
  });

  it('builds a change to a root build config alone and reports its failure', () => {
    const head = commit({ 'postcss.config.cjs': "throw new Error('broken postcss config');\n" });
    const { status, out } = verify(head);
    expect(out).toContain('verify: building');
    expect(out).toContain('VERIFY FAIL: build failed');
    expect(status).toBe(1);
  });

  it('builds a change to a root tsconfig variant alone', () => {
    const head = commit({ 'tsconfig.build.base.json': '{}\n' });
    const { status, out } = verify(head);
    expect(out).toContain('verify: building');
    expect(status).toBe(0);
  });

  it('fails a dependency change when the installed dependencies are for another lockfile', () => {
    const head = commit({ 'pnpm-lock.yaml': `${installedLock()}# not what is installed\n`, 'package.json': realPackageJson() });
    const { status, out } = verify(head);
    expect(out).toMatch(/VERIFY FAIL: .*pnpm-lock\.yaml.*reinstall/);
    expect(status).toBe(1);
  });

  it('fails a package.json-only change that its lockfile does not satisfy, with the installed lockfile unchanged', () => {
    base = commit({ 'pnpm-lock.yaml': installedLock(), 'package.json': realPackageJson() });
    const pkg = realPackageJson().replace(/"react": "[^"]*"/, '"react": "^17.0.0"');
    expect(pkg).toContain('"react": "^17.0.0"');
    const head = commit({ 'package.json': pkg });
    expect(git('diff', '--name-only', base, head)).toBe('package.json');
    const { status, out } = verify(head);
    expect(out).toMatch(/VERIFY FAIL: .*package\.json.*pnpm-lock\.yaml/);
    expect(status).toBe(1);
  });

  it('builds a dependency change when the installed dependencies match its lockfile', () => {
    const head = commit({ 'pnpm-lock.yaml': installedLock(), 'package.json': realPackageJson() });
    const { status, out } = verify(head);
    expect(out).toContain('build ok');
    expect(status).toBe(0);
  });

  it('rejects a Browser-check split across lines or with the state glued to the SHA', () => {
    const head = commit({ 'src/popup/main.js': "document.title = 'new';\n" });
    for (const body of [`Browser-check:\n${head} popup opened: renders`, `Browser-check: ${head}popup opened: renders`,
      `Browser-check: \`${head}\`popup opened: renders`]) {
      const { status, out } = verify(head, `${body}\n`);
      expect(out, body).toMatch(/VERIFY FAIL: .*Browser-check/);
      expect(status, body).toBe(1);
    }
    expect(verify(head, `- Browser-check: \`${head}\` popup opened: renders\n`).status).toBe(0);
  });
});
