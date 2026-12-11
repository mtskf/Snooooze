// Runs verify.mjs as the review runner does (`<base> <head> <PR-description-file>`,
// from the worktree root) against a throwaway git repo holding a tiny
// extension. Its node_modules links to this checkout's, so the real Vite builds it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const verifier = join(here, 'verify.mjs');
const nodeModules = resolve(here, '../../node_modules');

let repo;
let base;

const git = (...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo, encoding: 'utf8' });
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
  const r = spawnSync(process.execPath, [verifier, base, head, bodyFile], { cwd: repo, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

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
    'src/popup/main.js': "document.title = 'popup';\n",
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

  it('fails when a runtime path literal in src/ is not in the build', () => {
    const head = commit({ 'src/background/sw.js': "export const PAGE = 'src/options/index.html';\n" });
    const { status, out } = verify(head);
    expect(out).toContain('VERIFY FAIL: not in the build: src/options/index.html (from src/background/sw.js)');
    expect(status).toBe(1);
  });
});
