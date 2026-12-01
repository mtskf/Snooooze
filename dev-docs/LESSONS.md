# Development Lessons

Key insights and patterns learned during development. Read this before starting any task.

## 🎨 UI & UX
- **Calendar & Dropdowns**: For `react-day-picker`, wrap native selects with styled containers (`relative > absolute invisible select`) to keep accessibility while matching design.
- **Modals**: Stop propagation on `Escape` (`onKeyDown`) and use `tabIndex={-1}` to manage focus/closing behavior correctly (prevents closing parent popups).
- **Modal Isolation**: Disable global keyboard handlers when modals are open to prevent conflicts.
- **Undo Toasts**: Let the toast drive the deferred action (`onAutoClose` / `onDismiss`), never a parallel `setTimeout`. sonner pauses its timer on hover and while the page is hidden, so a wall-clock timer drifts from the visible Undo button. In sonner 2.x the `action` click fires neither callback. Because the timer stays paused while the page is hidden, flush pending actions on `visibilitychange` → hidden, or they wait indefinitely and are lost when the tab closes.
- **Defaults**: Do not hardcode UI fallbacks (e.g. `8`). Always derive initial state from `DEFAULT_SETTINGS` constants.

## 🏗️ Architecture & State
- **Settings Merge**: Always merge defaults (`{ ...defaults, ...user }`) to support new options safely.
- **Background Truth**: UI must fetch state via messages, not direct storage reads. Import logic belongs in the background/service layer.
- **Central Validation**: Use shared `src/utils/validation.js` for all data entry points (Import, Backup, Recovery).
- **Service Layer**: Delegate heavy logic (File IO, Repair) to `StorageService` to keep UI components thin.

## 🛡️ Robustness & Safety
- **Defensive Storage**: Always check for null/undefined before accessing storage properties. Initialize with defaults.
- **Promise Safety**: Always `.catch()` inside promise chains when using the mutex pattern (`p = p.then(...)`) to prevent permanent locks.
- **Infinite Loops**: In periodic tasks (`popCheck`), ensure failed items are modified/flagged to prevent retry loops.
- **Error Handling**: Wrap critical reads (`getSettings`) in try-catch with safe fallbacks.
- **Restore Target Window** (verified in Chromium 145): `tabs.create({ windowId })` aimed at a popup lands in a normal window, so filtering `getLastFocused` is unnecessary. With no window open, `tabs.create` without `windowId` throws "No current window", and `windows.create({})` leaves a blank new-tab page; open the window with the first URL instead.

## 🧪 Testing & Process
- **Global Stubbing**: Use `vi.stubGlobal` / `vi.unstubAllGlobals` in tests to prevent state leakage (e.g. `chrome` object).
- **DOM Requirements**: UI components (Popup, Options) need `jsdom` environment.
- **PR Checks**: Verify PR status before pushing follow-ups to avoid working on merged branches.
