# Project Rules

> Quick reference for AI coding assistants

See more details:

- `dev-docs/ARCHITECTURE.md` - Implementation details (structure, algorithms, file organization)
- `dev-docs/SPEC.md` - Requirements (behavior, timing, constraints)

## Overview

Chrome Extension (Manifest V3) - Snooze tabs and automatically restore them at a specified time

- **Stack**: React 18 + TypeScript, Tailwind CSS + shadcn/ui, Vite, Vitest
- **Entry Point**: `src/background/serviceWorker.ts` (Alarm, onInstalled, onStartup)
- **Data Model**: `snoooze_v2` - items (UUID→Item), schedule (timestamp→UUIDs)
- **Storage**: chrome.storage.local (main) + chrome.storage.session (failed tabs)
- **Flow**: Snooze (validate→save→close) → Restore (alarm→retry 3x→reschedule if failed)
- **Concurrency**: Promise-chain mutex + 2s backup debounce + restore flag
- **Backup/Recovery**: 3-tier (valid→sanitized→empty), recovery notify: 5min, storage warning: 24h

## Commands

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start dev server (HMR enabled) |
| `npm run build` | Production build to `dist/` |
| `npm test` | Run all tests |
| `npm run typecheck` | Type check |

## Code Style

- TypeScript strict mode, no `any` types
- Use named exports, not default exports
- CSS: use Tailwind utility classes, no custom CSS files

## Testing

- External APIs must be mocked
- Chrome API mocked via `@/utils/ChromeApi.ts`

### E2E check before merge

Unit tests run on mocks, so they can pin a wrong path or API assumption and stay green (it happened with the icon and options-page paths). Before merging, run the checks below whenever a change can only be proven against a real build or browser.

- Needed when the change touches: `public/manifest.json` or build config, any path resolved at runtime (`runtime.getURL`, `iconUrl`, HTML pages, assets), or behaviour that depends on real `chrome.*` semantics (alarms, notifications, windows/tabs, storage quota, service worker lifecycle).
- Build check (always, for the cases above): build to a temp dir (`npx vite build --outDir <tmp> --emptyOutDir`, not the shared `dist/`), then confirm every path in the built `manifest.json` and every extension-local runtime path in `src/` resolves to a file in that output. Match on the path relative to the output root, ignoring any query string or fragment (`src/options/index.html?showFailedTabs=true` and `src/options/index.html#settings` both mean `src/options/index.html`); keep the full URL for the browser check.
- Browser check: if the change's behaviour needs a real Chrome to prove (e.g. a notification shows, an alarm fires once, a window type is skipped), verify it with whatever browser tooling is available. If it cannot be verified in this session, do not merge: open the PR without merging, write the manual steps and what is still unverified in the PR description, and stop for a human.
- Record which checks ran, and their results, in the PR description.

## Constraints

- Manifest V3: Service Worker environment (no DOM API)
- Storage: chrome.storage.local (quota limits apply)

<!-- skill-paths
worktree-disposable: node_modules/, dist/, coverage/
-->
