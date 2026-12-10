# Development Lessons

Key insights and patterns learned during development. Read this before starting any task.

## 🎨 UI & UX
- **Literal Tailwind Classes**: Never assemble a class name at runtime (``hover:text-[${hex}]``): Tailwind only generates what it finds literally in the source. Unit tests stay green on this, so check the built CSS.
- **Calendar & Dropdowns**: For `react-day-picker`, wrap native selects with styled containers (`relative > absolute invisible select`) to keep accessibility while matching design.
- **Modals**: Stop propagation on `Escape` (`onKeyDown`) and use `tabIndex={-1}` to manage focus/closing behavior correctly (prevents closing parent popups).
- **Modal Isolation**: Disable global keyboard handlers when modals are open to prevent conflicts.
- **Radix Dialog without a Trigger**: Escape is caught on `document` in the capture phase and React can re-render before the event reaches `window`, so a window-level Escape handler may already see the modal as closed; call `stopPropagation()` in `onEscapeKeyDown`. On close Radix focuses its Trigger, so with no Trigger focus drops to `<body>`; send it back yourself in `onCloseAutoFocus`.
- **Undo Toasts**: Apply the action at once and make Undo a compensating action (e.g. re-insert), never defer the commit to the toast closing or to `visibilitychange` / unmount. A `chrome.runtime.sendMessage` sent while the page is torn down is dropped when the service worker is asleep, so nothing may depend on the page staying alive (ADR-030). In sonner 2.x the `action` click fires neither `onAutoClose` nor `onDismiss`.
- **Defaults**: Do not hardcode UI fallbacks (e.g. `8`). Always derive initial state from `DEFAULT_SETTINGS` constants.

## 🏗️ Architecture & State
- **Settings Merge**: Always merge defaults (`{ ...defaults, ...user }`) to support new options safely.
- **Background Truth**: UI must fetch state via messages, not direct storage reads. Import logic belongs in the background/service layer.
- **Central Validation**: Use shared `src/utils/validation.ts` for all data entry points (Import, Backup, Recovery).
- **One Timezone**: Anything that reads a date or hour (snooze math, list grouping, labels, calendar) must use `resolveTimezone(settings.timezone)` with `date-fns-tz` or `Intl` with an explicit `timeZone` (wall time → instant goes through `wallTimeToInstant`, ADR-034), never the system clock fields (`getHours`, `toDateString`, `toLocale*` without `timeZone`). Otherwise the shown day disagrees with the snooze when the setting differs from the system zone.
- **Keep UI imports out of service-worker modules**: the worker imports `constants.ts`, so anything placed there ships in the chunk it loads. Putting lucide icons there pulled React into that shared chunk with tests still green; UI-only tables (icons, palettes) live in `snoozeOptions.ts`. Check the built chunk after moving code into a shared module.
- **Service Layer**: Delegate heavy logic (File IO, Repair) to `StorageService` to keep UI components thin.

## 🛡️ Robustness & Safety
- **Defensive Storage**: Always check for null/undefined before accessing storage properties. Initialize with defaults.
- **Promise Safety**: Always `.catch()` inside promise chains when using the mutex pattern (`p = p.then(...)`) to prevent permanent locks.
- **Infinite Loops**: In periodic tasks (`popCheck`), ensure failed items are modified/flagged to prevent retry loops.
- **Error Handling**: Wrap critical reads (`getSettings`) in try-catch with safe fallbacks.
- **Restore Target Window** (verified in Chromium 145): `tabs.create({ windowId })` aimed at a popup lands in a normal window, so filtering `getLastFocused` is unnecessary. With no window open, `tabs.create` without `windowId` throws "No current window", and `windows.create({})` leaves a blank new-tab page; open the window with the first URL instead.

## 🧪 Testing & Process
- **Global Stubbing**: Use `vi.stubGlobal` / `vi.unstubAllGlobals` in tests to prevent state leakage (e.g. `chrome` object).
- **onInstalled in a test browser** (Chrome for Testing 147, `--load-extension`): a first launch fires `reason: "install"` as in the store. Relaunching the same profile with a bumped version fired `install` again and opened a second welcome tab, and `chrome.runtime.reload()` disables the extension (disable reason `1<<24`), so neither one tests the update path. Check update behaviour with Load unpacked plus the Reload button in Developer mode.
- **Self-closing pages in e2e**: After an action that makes a page close itself (a successful snooze calls `window.close()` in `src/popup/Popup.tsx`), never evaluate inside that page: `popup.waitFor(...)` raced the close and failed about half the time with `Runtime.evaluate: Session with given id not found.` Record the page's tab id first and check from another page (Options) that it is gone with an unfiltered `chrome.tabs.query({})`; a URL-filtered query can pass when the popup navigated away instead of closing. A 200 ms delay before the old line reproduces the original race. The new check was proved non-vacuous by stubbing `window.close` on the popup, which makes the tab-id check fail, and it passes with `window.close` restored (PR #240).
- **Timezone Tests**: Vitest does not pin `TZ`. Use `OTHER_TZ` from `src/test/timezones.ts` as `settings.timezone` so code that wrongly reads the system zone fails on any machine.
- **DOM Requirements**: UI components (Popup, Options) need `jsdom` environment.
- **PR Checks**: Verify PR status before pushing follow-ups to avoid working on merged branches.
