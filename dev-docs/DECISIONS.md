# Architecture Decision Records

Documents significant architectural decisions made during development.

## ADR-001: Revert Window Grouping
- **Status**: Superseded by ADR-035. Window grouping came back two days after this entry and is in the current code.
- **Context**: We initially implemented a feature to group snoozed tabs by their original "Window" in the Options UI.
- **Decision**: We reverted this change.
- **Consequences**: Snoozed tabs are stored and displayed individually. This simplifies the restoration logic and gives users more granular control over individual tabs, while still allowing them to snooze a whole window at once (creates multiple individual snooze entries).

## ADR-002: Restoration Target by Scope
- **Context**: Users snooze either selected tabs or an entire window. The restore target should stay consistent with that scope.
- **Decision**: Restoration is based on snooze scope, not a global setting.
    - **Window snoozes** restore in a *new window* to preserve the group context.
    - **Single/selected snoozes** restore into the *last focused window*.
- **Consequences**: Behavior is predictable and aligns with the original snooze intent. The Options "Open in New Tab" setting does not control restoration.

## ADR-003: Timezone Handling
- **Context**: Browsers run on system time, but accurate timezone handling can be complex.
- **Decision**: We use the browser's built-in `Intl.DateTimeFormat().resolvedOptions().timeZone` to detect the system timezone automatically.
- **Consequences**: The manual timezone selector is removed from the UI, simplifying the user experience. Snooze times are calculated based on the precise system timezone (IANA ID), ensuring accuracy without user configuration.

## ADR-004: Export/Import Format
- **Context**: Users may want to backup/restore snoozed tabs or transfer data between computers.
- **Decision**: Use a custom JSON format that mirrors the internal storage structure.
- **Consequences**: Ensures full fidelity of data (preserves snoozed time, creation time, original favicon, and "open in new window" preference). While not directly compatible with OneTab's text format, it prevents data loss during backup/restore cycles.

## ADR-005: Shift+Shortcut Scope Switching
- **Context**: Users need a quick way to toggle between snoozing selected tabs vs. entire window.
- **Decision**: Use `e.shiftKey` directly in keyboard handler rather than relying on React state for immediate scope detection.
- **Consequences**: Shift+L correctly snoozes all window tabs while L alone snoozes only selected. Visual state updates when Shift is held for user feedback.

## ADR-006: Options Page Search
- **Context**: Users with many snoozed tabs found it difficult to locate specific items.
- **Decision**: Implemented a client-side search filter in `Options.jsx` that matches against both Title and URL.
- **Consequences**: `SnoozedList` remains a presentational component. The search supports space/comma-separated "AND" logic (e.g., "google work" finds tabs matching both terms).

## ADR-007: Calendar Modal Overlay
- **Context**: The standard `Popover` for calendar selection felt too subtle and sometimes closed unexpectedly.
- **Decision**: Replaced the `Popover` with a full-screen semi-transparent modal overlay.
- **Consequences**: Provides stronger focus on the "Pick Date" action. The calendar is centered, and clicking the overlay reliably dismisses it. The overlay is now the Radix `Dialog` (role, focus trap, focus return to Pick Date) with a Cancel button for anyone who can't use Escape or the backdrop.

## ADR-008: Custom Calendar Dropdown
- **Context**: `react-day-picker` v8's default dropdowns are native unstyled elements, while Shadcn UI typically uses its own `Select` component (which is complex to integrate cleanly into v8 due to focus management).
- **Decision**: Implemented a custom `Dropdown` component that layers an invisible native `<select>` over a purely visual label + chevron.
- **Consequences**: Achieves the visual fidelity of Shadcn's design system while leveraging the robust, accessible native navigation logic of `react-day-picker`. Since `react-day-picker` 9 its own `Dropdown` renders this same layout (a root span holding the native `<select>` and an `aria-hidden` label with a chevron), so from v10 the wrapper only styles it through `classNames` (`dropdown_root`, `dropdown`, `caption_label`) and supplies the lucide chevrons; there is no custom `Dropdown` component any more.

## ADR-009: Single-Letter Hotkeys
- **Context**: Originally each snooze option had two shortcuts (number + letter), making the UI cluttered and hard to remember.
- **Decision**: Simplified to single-letter shortcuts only (L, E, T, S, N, W, M, P for Pick Date).
- **Consequences**: Cleaner UI with one shortcut badge per option. Users can still customize shortcuts in Settings. The "Pick Date" option is now also configurable.

## ADR-010: Options Page Component Split
- **Context**: `Options.jsx` was becoming monolithic, mixing layout code for distinct sections (Time, Shortcuts, Global Actions) with state management.
- **Decision**: Extracted logical sections into separate components: `TimeSettings`, `GlobalShortcutSettings`, and `SnoozeActionSettings`.
- **Consequences**: `Options.jsx` is now a cleaner orchestrator. Logic for each section is encapsulated, making maintenance and future updates (like adding more settings) much easier.

## ADR-011: Appearance Themes
- **Context**: Users interpret color differently; some prefer a calm monochromatic look ("Neo Carbon"), while others need strong visual cues for urgency or categorization.
- **Decision**: Introduced an "Appearance" setting with three distinct themes:
    1. **Default**: Monochromatic Blue/Indigo gradient (Calm, Professional).
    2. **Vivid**: Semantic colors distinct for each time option (Cyan, Purple, Green, Yellow, etc.).
    3. **Warm Heatmap**: Gradient from Red (Urgent/Critical) to Orange/Yellow (Distant) to visualize priority.
- **Consequences**:
    - `constants.js` now exports `DEFAULT_COLORS`, `VIVID_COLORS`, and `HEATMAP_COLORS`.
    - Components (`Popup`, `ShortcutEditor`, `SnoozedList`) subscribe to `settings.appearance` to dynamically resolve Tailwind color classes.
    - "Delete" actions also inherit the theme's critical color (e.g., Rose for Vivid, Red for Heatmap).

## ADR-012: Auto Backup Fallback
- **Context**: Users reported data loss when `snoozedTabs` storage became corrupted (cause unknown, possibly browser crash or extension update race).
- **Decision**: Implement automatic backup and recovery system.
    - 3 rotating backups with 2-second debounce to avoid I/O spam during rapid snoozing.
    - Validation on read (`getValidatedSnoozedTabs`) with auto-recovery from backup.
    - Recovery notification with 5-minute deduplication via `chrome.storage.session`.
- **Consequences**:
    - New `src/utils/validation.js` for data integrity checks.
    - `initStorage()` now validates and creates initial backup for existing users (migration).
    - Slight storage overhead (~3x for backups), acceptable for data safety. To keep it small, items store only favicons the list can show (no `data:` URIs), and rotation removes the oldest backup before writing the new one. `unlimitedStorage` was not added: it would only hide the growth and adds a permission.

## ADR-013: Storage Size Warning & Hysteresis
- **Context**: `chrome.storage.local` has a quota (5MB default, unnecessary to hit but implementations vary). If storage fills up, writes fail silently or with errors, causing data loss.
- **Decision**: Monitor usage with `getBytesInUse(null)` against a 10MB baseline (safe upper bound for most contexts with `unlimitedStorage`).
    - **Hysteresis**: Warn at 80%, only clear warning when usage drops below 70%. Prevents warning "flickering" if user deletes just one tab.
    - **Throttling**: Notifications limited to once per 24 hours to avoid annoyance.
    - **Firefox Handling**: `getBytesInUse` is missing in Firefox for local storage. We wrap calls in try-catch and silently disable the check features.
- **Consequences**: Users get advanced warning before catastrophic failure. Options page banner provides persistent visual cue. Firefox users don't get warnings but also don't get crashes.

## ADR-014: Centralized Import Validation
- **Context**: `Options.jsx` had a weak local `validateImportData` that only checked for `parseInt`-able keys and presence of `url`/`title`. This allowed malformed data (missing `creationTime`, `popTime`) to be imported, causing issues downstream.
- **Decision**: Replace local validation with the shared `validateSnoozedTabs` from `src/utils/validation.js`.
- **Consequences**: Import now enforces the same strict schema as the backup/recovery system. Invalid imports are rejected with detailed error logging. Single source of truth for data validation.


## ADR-016: Calendar Keyboard Conflict Resolution
- **Context**: When the DatePicker calendar was open, global keyboard shortcuts (Arrow keys, Enter, letter shortcuts) still fired, causing accidental snoozes or focus jumps.
- **Decision**: Pass `isCalendarOpen` state from `Popup.jsx` to `useKeyboardNavigation` hook. If true, the handler returns early, disabling all global shortcuts.
- **Consequences**: Calendar navigation is unobstructed. Users can use arrows and Enter within the calendar without side effects. Escape closes only the calendar: the Radix Dialog handles it and stops it before the window-level handler that closes the popup.

## ADR-017: Defensive Storage Access
- **Context**: Code review identified that `getSnoozedTabs()` could return `undefined` if storage was cleared or corrupted, and subsequent code would crash trying to access properties.
- **Decision**: Add explicit null/undefined guards at the start of all functions that depend on `snoozedTabs`:
    - `addSnoozedTab`: Initialize to `{ tabCount: 0 }` if missing.
    - `removeSnoozedTabWrapper`, `removeWindowGroup`, `restoreWindowGroup`: Return early if missing.
- **Consequences**: Extension is resilient to storage clearing (via DevTools or browser reset). No crashes, no data corruption—just graceful no-ops.

## ADR-018: Prioritize Storage Persistence (Safe Snooze)
- **Context**: Previous implementation closed the tab *before* confirming it was saved to storage. If the storage write failed (e.g., quota exceeded), the user lost the tab permanently.
- **Decision**: Invert the order of operations in `snooze()`.
    1. Write to `chrome.storage.local`.
    2. Wait for success/mutex release.
    3. Close the tab.
- **Consequences**: If storage fails, the write promise rejects, the error is caught, and the tab **remains open**. Data safety is prioritized over UI responsiveness (though the delay is usually negligible).

## ADR-019: Fail-Safe Restoration
- **Context**: During restoration (`popCheck`), if creating a new window or tab failed (e.g., invalid URL), the entire batch was sometimes removed from storage, causing data loss.
- **Decision**: `restoreTabs` now tracks success/failure per tab.
    - Only successfully restored tabs are removed from storage.
    - Tabs that throw errors during creation remain in storage (preserved).
- **Consequences**: Ensures zero data loss even in edge cases (browser glitches, invalid restored URLs). Failed tabs stay in the list (or reappear) so the user can try again or manually copy the URL.

## ADR-020: Remove "Open in New Tab" Setting
- **Context**: The codebase contained an `openInNewWindow` flag and setting, but it was inconsistently applied and effectively unused by the restoration logic (which enforces New Window for groups and Last Focused for singles).
- **Decision**: Clean up the codebase by completely removing the `openInNewWindow` parameter and setting.
- **Consequences**: Reduced cognitive load and potential for bugs. Restoration behavior is now purely determined by **Snooze Scope** (see ADR-002), which is the intended design.

## ADR-021: Repairable Import Validation
- **Context**: Users trying to import `snoozedTabs` JSON sometimes faced rejection due to minor inconsistencies (e.g., `tabCount` mismatch) even if the tab data itself was valid.
- **Decision**: Enhance `validateSnoozedTabs` to return a `repairable` flag.
    - If `valid: false` but `repairable: true`, the Options UI offers to "Sanitize & Import".
    - Sanitization recalculates `tabCount` and filters out strictly invalid entries while keeping the partial valid data.
- **Consequences**: Better UX for users restoring backups from slightly different versions or manually edited files. Prevents "all or nothing" rejection.

## ADR-022: Centralize Import/Export Logic
- **Context**: `Options.jsx` contained file reading, JSON parsing, validation, sanitization, and merge logic, making UI code harder to maintain and test.
- **Decision**: Move import/export workflows into `src/utils/StorageService.js` and keep the Options UI as a thin caller that only handles success/error messaging.
- **Consequences**: Import/export behavior is reusable and testable in isolation. UI code is simpler, and validation/sanitization is consistently applied via the shared service.

## ADR-023: Popup Settings via Background
- **Context**: Popup read settings from `chrome.storage.local` directly, which drifted from the V2 data flow and bypassed the background’s adapter logic.
- **Decision**: Fetch settings through the background message API (`getSettings`) to keep a single access path for UI state.
- **Consequences**: Popup stays consistent with background-managed defaults and avoids direct storage coupling.

## ADR-024: Import Merge Uses Background Data
- **Context**: Import previously merged against `chrome.storage.local.snoozedTabs` (legacy) and could overwrite current V2 data.
- **Decision**: Fetch current data via the background (`getSnoozedTabs`) before merge, then persist with `setSnoozedTabs`.
- **Consequences**: Import respects the V2 source of truth and avoids data loss when legacy keys are absent.

## ADR-025: Startup V2 Recovery Notification
- **Context**: Corrupt V2 data was not triggering recovery or user notification on startup.
- **Decision**: Validate `snoooze_v2` in `initStorage()` and, on failure, recover from backups and set `pendingRecoveryNotification` in session storage.
- **Consequences**: Recovery runs automatically on startup and a user-facing notification can be shown by the service worker.

## ADR-026: V2 Normalized Storage Schema
- **Context**: V1 storage used a time-indexed array format (`{ timestamp: [tab1, tab2] }`). This made looking up specific tabs by ID (for removal or de-duplication) O(N) and complex. It also tied data strictly to time buckets.
- **Decision**: Migrate to a normalized relational model:
    - `items`: Map of `uuid -> TabData`.
    - `schedule`: Map of `timestamp -> [uuid]`.
- **Consequences**:
    - **O(1) Access**: Tabs can be looked up, updated, or removed by ID instantly.
    - **Flexibility**: Scheduling logic is decoupled from tab data. A tab can be rescheduled just by moving its UUID in `schedule`.
    - **Deduplication**: UUIDs enforce uniqueness.
    - **Migration**: Requires a migration step to convert V1 data to V2 on startup. `snoozeLogic.js` handles this transparently.

## ADR-027: UUID-based Tab Identification
- **Context**: Chrome's `tab.id` is ephemeral and reused across sessions. It cannot be used as a stable identifier for long-term storage (snoozed tabs).
- **Decision**: Generate a distinct UUID (v4-style) for every snoozed tab at the moment of snoozing.
- **Consequences**:
    - **Stable Identity**: Each snoozed item has a permanent unique ID.
    - **Safe Restore**: We don't rely on browser internal IDs.
    - **Idempotency**: Operations like "Remove Item" are safe and exact, even if the user has multiple tabs with the same URL.

## ADR-028: Centralized Chrome API Wrapper
- **Context**: Direct `chrome.*` API calls were scattered across 7+ files with inconsistent error handling, mixing callback and Promise patterns, and lacking a centralized abstraction for testing and Firefox compatibility.
- **Decision**: Implement `src/utils/ChromeApi.js` as a unified wrapper for all Chrome Extension APIs:
    - **Wrapped APIs**: storage (local/session), tabs, windows, notifications, alarms, runtime, commands
    - **Promise-based**: Convert all callback-based APIs (commands.getAll, runtime.openOptionsPage) to Promises for async/await support
    - **Error Handling**: Consistent try-catch patterns with descriptive error messages
    - **Firefox Compatibility**: Graceful fallbacks for unsupported APIs (session storage, getBytesInUse)
    - **Event Listeners Excluded**: Keep direct calls for chrome.runtime.onInstalled, chrome.alarms.onAlarm, etc., as they're one-time registrations
- **Consequences**:
    - **Consistency**: All Chrome API interactions go through a single abstraction layer
    - **Testability**: Centralized mocking point for all Chrome API interactions in tests
    - **Error Handling**: Uniform error handling and logging across the codebase
    - **Maintainability**: Easier to add retry logic, rate limiting, or API pattern updates in one place
    - **Code Quality**: Reduced code duplication and improved readability with consistent async/await patterns

## ADR-029: Chrome-only Target (Firefox Dropped)
- **Context**: A Firefox manifest and `build:firefox` script existed, but the build never worked (popup/options paths missing from `dist/`, `service_worker` background instead of `background.scripts`) and nobody tested it. The Firefox fallbacks in ADR-013 and ADR-028 kept code paths alive for a target that did not ship.
- **Decision**: Support Chrome only. Remove the Firefox manifest, the build script, the `about:addons` branch in the shortcut settings, and the `chrome.storage.session` / `getBytesInUse` feature detection in `ChromeApi.ts`.
- **Consequences**: Supersedes the Firefox parts of ADR-013 and ADR-028. The existing try/catch in `ChromeApi.ts` still turns a failed session-storage or size read into a safe default, so behaviour on error is unchanged. Re-adding Firefox would need a working manifest and real testing, not a revival of the old fallbacks.

## ADR-030: Immediate Delete with Re-insert Undo
- **Context**: Options delete was deferred: the item stayed stored until the Undo toast closed, with a flush on `visibilitychange` / unmount. When the service worker was asleep, the flush's `chrome.runtime.sendMessage` during page teardown never reached it, so deleting and then closing the tab within 5s left the item stored (10/10 runs in Chrome for Testing). A commit that depends on the page staying alive cannot be made reliable.
- **Decision**: Delete at once. Undo sends `REINSERT_SNOOZED_ITEMS`, which puts the deleted items back unchanged (same id, popTime, groupId, index) under `storageLock`. Storage is the single source of truth; the toast is UI only.
- **Consequences**: Closing the page never loses a delete. Undo is idempotent (ids already stored are skipped) and rejects on failure so the page shows an error toast. An item whose popTime passed before Undo keeps it and is restored by the next `popCheck`. The optimistic `pendingTabIds` filtering in the list is gone.

## ADR-031: One Static Page per Language for the Site
- **Context**: The GitHub Pages site swapped English and Japanese text with JavaScript after load. Crawlers and link previews only ever saw the English HTML, the Japanese page had no URL of its own, and the swap needed a fixed language toggle and a copy of every string in a script.
- **Decision**: Keep plain HTML and CSS with no build. English is `docs/index.html`, Japanese is `docs/ja/index.html`; they share `docs/landing.css` and link to each other with `hreflang`. Each page has its own title, description and OGP tags.
- **Consequences**: No JavaScript on the site. A copy change has to be made in both files, and a release bump updates the version in both footers (and the JSON-LD in `docs/index.html`).

## ADR-032: Store Title and Summary Come from `_locales`
- **Context**: The Chrome Web Store has no title or summary field of its own: the title is the manifest `name` (max 75 characters) and the summary is the manifest `description` (max 132). With `name` set to `Snooooze`, store searches for "snooze tabs" had nothing to match. A Japanese listing is only offered for locales the package ships in `_locales/`.
- **Decision**: `name` and `description` in `public/manifest.json` are `__MSG_extName__` / `__MSG_extDescription__`, with `default_locale: "en"` and messages in `public/_locales/en` and `public/_locales/ja`. The title stays the brand plus what it does ("Snooooze – Snooze Tabs & Reopen Later"), one phrase, so it stays clear of the keyword-spam policy. Only these two strings are localised; the extension UI stays English. Long descriptions are `docs/STORE_DESCRIPTION.txt` and `docs/STORE_DESCRIPTION.ja.txt`; the images in `docs/store/` are rebuilt from a real build by `scripts/store-assets/capture.mjs`.
- **Consequences**: chrome://extensions and the toolbar tooltip show the longer name, in Japanese for Japanese Chrome. The new title and summary reach the store only with the next uploaded package. Notification titles keep the short `Snooooze`. `src/manifest.test.ts` pins the length limits and that both locales define the same keys.

## ADR-033: One Build for Chrome and Edge, Told Apart by User Agent
- **Context**: The same package is to be listed on Microsoft Edge Add-ons as well as the Chrome Web Store. The extension pages had one browser-specific link, `chrome://extensions/shortcuts` in the shortcut settings; there are no store URLs inside the extension. Edge certification rejects a listing whose name or description names Chrome, and the long descriptions did.
- **Decision**: Keep one build. Where a page needs a browser-specific URL, choose it at run time from `navigator.userAgent`: Edge keeps an `Edg/` token in its reduced user agent. The check lives in `src/utils/browser.ts`. The store listing text is browser-neutral ("your browser"), one file per language shared by both stores, so a copy change is made once. Edge-only search terms are kept beside it in `docs/STORE_SEARCH_TERMS*.txt`. `src/manifest.test.ts` and `src/storeListing.test.ts` pin that no listing string names Chrome and that Edge's limits hold. The privacy policy, which both stores link to, is browser-neutral too (one policy for both stores, by the owner's call). The website stays Chrome-worded until the Edge listing exists and has a URL to link to.
- **Consequences**: ADR-029's "Chrome only" now means Chromium stores that take the same package; Firefox stays out. In Edge 158 (macOS, 2026-12-04) the build loads and the shortcut button opens `edge://extensions/shortcuts`; the popup, alarms, notifications and restore have not been tried in Edge yet. In two fresh Edge 158 profiles with the unpacked build loaded by `--load-extension`, the suggested `Command+Period` stayed unbound (a store install was not tried): `commands.getAll` returns an empty shortcut and the profile has no binding, while `edge://extensions/shortcuts` shows `⌘.` greyed out as a placeholder (editing the field shows it empty). So Options' "Not set" and the welcome card's puzzle-piece step are correct there, and the user sets the key from that page; why Edge declines to bind it was not traced. Chrome was not rechecked. Any future store link (such as a review prompt) should branch through `src/utils/browser.ts` rather than adding a second detection.

## ADR-034: Recurring Snooze as a Rule on the Item
- **Context**: Users want a tab to come back on a pattern ("every weekday at 9"), not once (TODO "繰り返しの snooze"). The store is `snoooze_v2`: `item.popTime` is the truth and `schedule` is an index rebuilt from it, and validation, recovery, backup, import and export all build on that.
- **Decision**:
    1. **Rule shape**: one optional field on the item, `repeat: { days: number[]; minute: number }`. `days` are weekdays 0–6 (`Date.getDay` numbering), ascending, unique, non-empty; `minute` is 0–1439 since midnight. "Every day" = `[0..6]`, "Every weekday" = `[1..5]`, "Every week" = `[picked weekday]`. Monthly rules and intervals are out (YAGNI). The time is stored, not read from `popTime`, because a failed restore moves `popTime` +5 min and that must not drift the series.
    2. **Timezone**: occurrences are wall-clock times in `resolveTimezone(settings.timezone)`, read when the next occurrence is computed. Nothing passes through the host zone. The wall date comes from `Intl.DateTimeFormat` parts with an explicit `timeZone`; day stepping and weekdays use `Date.UTC` / `getUTCDay`; `wallTimeToInstant(y, m, d, minute, tz)` converts with offsets read from `Intl`. This is a deliberate, narrow exception to "use date-fns-tz" (LESSONS "One Timezone"): `fromZonedTime` was measured to resolve DST folds and gaps differently depending on the host zone. Rule: with `u = Date.UTC(y, m, d, 0, minute)`, probe the offsets 36 h before and after `u` (real offsets lie in −12 h…+14 h and zones never change offset twice within 72 h); each offset `o` with `offsetAt(u − o) === o` is a valid reading. A fold (two valid) takes the earlier instant; a gap (none valid) takes `u − offsetBefore`, i.e. shifted forward by the gap (New York 2026-03-08 02:30 → 03:30 EDT). The same rule, zone and reference give the same `popTime` on any host.
    3. **No catch-up, never earlier than chosen**: after a restore the next occurrence is the first one strictly after `max(now, item.popTime)`. A browser closed for a week opens the tab once. An early manual Restore consumes the occurrence it was waiting for, so a series never starts before the date the user picked.
    4. **No schema version bump**: the field is optional and additive. Old data and exports have no `repeat` and stay one-shot. An older extension importing a new export drops the field (its `normalizeItem` rebuilds known fields); one reading stored data keeps it unvalidated and deletes the item after restore. Both degrade to one-shot, never to a broken store.
    5. **A bad `repeat` invalidates the store but never drops the tab**: `validateTabEntry` (the `normalizeItem` gate) ignores `repeat`; `validateSnoozedTabsV2` checks it per item. An invalid `repeat` triggers the usual read-repair (with the recovery notice), the repair keeps the item, and `normalizeItem` copies `repeat` only when `isValidRepeat`, so the tab survives as a one-shot. Import goes through the same `normalizeItem`.
    6. **One helper for every successful restore** (`completeRestore`), used by `popCheck` and the manual group restore: repeating items move to their next occurrence, one-shots are removed. One `now` per batch, so members with the same rule stay in one bucket. It reads `repeat` and the old `popTime` from the stored copy, so a repeat stopped or an item deleted meanwhile is not resurrected. If computing an item's next occurrence throws, that item is removed instead: the cleanup must not abort, or a restored tab left due reopens every minute.
    7. **Stop repeating** removes the field and keeps the next occurrence as a one-shot (Delete already removes the series). Message `stopRepeating { ids }`; Options sends a tab's id or every stored id of a group, never only the search matches.
    8. **Options link click** on a repeating tab opens it without removing the item (one-shots are still removed): removing would silently end the series.
    9. **UI**: only Pick Date gets a repeat choice, a native select ("Don't repeat", "Every day", "Every weekday", "Every week") above the calendar. The first `popTime` is the first occurrence on or after the picked date, strictly after now (`nextOccurrence(repeat, now, tz, pickedDate)`), so "Every weekday" with a Saturday picked starts on Monday. `startDayOn(day)` (one-shot time, the calendar's disabled predicate and the handler guard) becomes `wallTimeToInstant(pickedDate, start-day, tz)`, so every Pick Date mode uses one host-independent rule; this also fixes the one-shot time on hosts whose zone differs from the settings zone around a DST change. The disabled predicate stays keyed to the picked day in repeat mode too (conservative).
    10. **Manual Restore is bound to the occurrence shown**: Restore still acts on every stored member of the group, and the page sends the earliest `popTime` among them (unfiltered, so search never changes it). Under the restore lock, if no member is stored or their earliest `popTime` differs, nothing opens: an alarm restore that ran first already moved or removed them. An alarm and a click for the same occurrence open one window.
    11. **Mixed groups** (reachable only through import or partial state): the rule is per item. The group header shows the shared rule, or "Some tabs repeat" when members differ; "Stop repeating" on the header stops every member. Restoring a mixed group reschedules the repeating members and removes the rest.
- **Consequences**: Validation, recovery, backup, `buildSchedule`, import and export work unchanged apart from carrying the field. The restore lock now guards against a moved group as well as a removed one (`restoreWindowGroup(groupId, popTime)`). SPEC gains a Repeat section; its manual group restore sentence becomes occurrence-bound, and stop repeating and restore cleanup join the writers that patch an unsaved repair. When storage is so full that even the patched next times don't fit, the opened repeating tabs are removed (the series ends), so they never reopen every minute. The `getTime` presets (Tomorrow, This Weekend, ...) and the Popup's early-morning / end-day tests later moved to the same rule (`wallToday` + `instantOn`, built on `wallTimeToInstant`), so a preset and Pick Date give the same instant for the same date and wall time on any host.

## ADR-035: Window Groups in the Options List
- **Context**: ADR-001 (in the initial commit, 2025-12-16) says grouping by window in Options was reverted. Two days later grouping was implemented again (`27e9f47`, PR #18) and has stayed: a window snooze gives its items a shared `groupId`, and Options shows them together.
- **Decision**: Keep window groups. Each tab is still stored as its own item. `selectSnoozedItemsByDay` (`src/utils/selectors.ts`) buckets items by calendar day, then splits each day into solo tabs and groups by `groupId`; `SnoozedList` renders one "Window Group" card per group per day. Its Restore, Delete and Stop repeating act on every stored member of the group, including members on another day's card or hidden by a search.
- **Consequences**: Supersedes ADR-001. A window snooze is still restorable as a whole in a new window (ADR-002), and a single tab of a group can still be deleted on its own. Data stays one item per tab, with `groupId` optional (`null` or absent for a solo tab).
