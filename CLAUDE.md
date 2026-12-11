# Snooooze

Chrome extension (Manifest V3, Chrome only): snooze tabs and reopen them at a set time. React 19 + TypeScript, Tailwind + shadcn/ui, Vite, Vitest.

Read before changing behaviour:

- `dev-docs/LESSONS.md` - past mistakes to avoid
- `dev-docs/ARCHITECTURE.md` - data model, flows, locking, recovery
- `dev-docs/SPEC.md` - required behaviour and timing
- `dev-docs/DECISIONS.md` - ADRs; `dev-docs/TODO.md` - backlog

## Commands

Package manager is pnpm. There is no lint script.

| Command | Purpose |
|---------|---------|
| `pnpm exec vitest run` | Run all tests once (`pnpm test` watches in a terminal) |
| `pnpm typecheck` | Type check |
| `pnpm build` | Build the extension to `dist/` |
| `pnpm e2e` | Build to a temp dir and run the browser scenarios in Chrome for Testing |

`pnpm dev` is a plain Vite server and does not produce a loadable extension; load a build.

## Rules

- Save before closing: a tab is closed only after its snooze is written.
- Touch `snoooze_v2` only while holding `storageLock`, and read it through `getStorageV2` (`src/background/snoozeLogic.ts`). Each item's `popTime` is the truth; `schedule` is an index built from it.
- Call `chrome.*` through the wrappers in `src/utils/ChromeApi.ts`. Only listener registration and `sendMessage` in `src/messages.ts` go direct (ADR-028).
- The service worker has no DOM.
- No `any`. No new CSS files: `src/index.css` is the Tailwind entry; use Tailwind classes.

## Testing

Tests fake Chrome by stubbing the global `chrome` (`vi.stubGlobal`). `src/test/setup.ts` stubs only `storage.local`/`sync`, `runtime.sendMessage`, `tabs` and `windows`, so stub anything else the test needs (`alarms`, `notifications`, `storage.session`, ...).

### E2E check before merge

Unit tests run on mocks, so they can pin a wrong path or API assumption and stay green (it happened with the icon and options-page paths). Before merging, run the checks below whenever a change can only be proven against a real build or browser.

- Needed when the change touches: `public/manifest.json` or build config, any path resolved at runtime (`runtime.getURL`, `iconUrl`, HTML pages, assets), or behaviour that depends on real `chrome.*` semantics (alarms, notifications, windows/tabs, storage quota, service worker lifecycle).
- Build check (always, for the cases above): build to a temp dir (`pnpm exec vite build --outDir <tmp> --emptyOutDir`, not the shared `dist/`), then confirm every path in the built `manifest.json` and every extension-local runtime path in `src/` resolves to a file in that output. Match on the path relative to the output root, ignoring any query string or fragment (`src/options/index.html?showFailedTabs=true` and `src/options/index.html#settings` both mean `src/options/index.html`); keep the full URL for the browser check.
- Browser check: if the change's behaviour needs a real Chrome to prove (e.g. a notification shows, an alarm fires once, a window type is skipped), verify it with `pnpm e2e`. If it cannot be verified in this session, do not merge: open the PR without merging, write the manual steps and what is still unverified in the PR description, and stop for a human.
- `pnpm e2e` (`scripts/e2e/run.mjs`) builds to a temp dir, loads it into a headless Chrome for Testing and runs `scripts/e2e/scenarios.mjs`; it exits 0 only if every scenario passes and prints the HEAD it tested. Run it on the head that will be reviewed, and again after any later push. Chrome for Testing is taken from `~/.cache/puppeteer/chrome` (newest first) or `CHROME_FOR_TESTING=<binary>`; if none is found it fails, and must not be installed by a worker. Add a task's checks as scenarios; do not write ad-hoc CDP scripts.
- What the user approved (2026-12-08) for unattended runs, and what the runner keeps to: it drives only a Chrome it launched itself; with a new temp profile; over a pipe or loopback only (it uses `--remote-debugging-pipe`); scenarios open only the extension's own pages and fixtures started for that run; it prints the tested SHA. `curl`, `wget` and `nc` stay denied. A change to the runner's launch or connect code (`run.mjs`) must pass review before any worker relies on it.
- Record which checks ran, and their results, in the PR description.
- Review admission enforces a floor of this: `scripts/e2e/verify.mjs` (declared as `verify:` below) runs before any review of a PR head. From the diff it builds and path-checks the head (after a `package.json` or `pnpm-lock.yaml` change, only once the worktree's install matches the head's lockfile), and for the browser-sensitive paths listed there it requires a PR-description line `Browser-check: <full head SHA> <state checked>: <what was observed>` for that exact head, so redo the check and the line after every push. Visible or real-Chrome changes outside its list still need the check by the rules above.

<!-- skill-paths
worktree-disposable: node_modules/, dist/, coverage/
verify: node scripts/e2e/verify.mjs
-->
