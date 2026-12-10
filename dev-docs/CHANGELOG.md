# Changelog

All notable changes to this project will be documented in this file.

## v0.3.7 - 2026-12-10

### Added
- **Restore time on popup rows**: Each popup row shows when it will restore (for example `Tue 8:00 AM`, or `at 8:00 AM` for Pick Date), in the Settings timezone. Rows update each minute, and a click on a row whose time has just changed refreshes it instead of snoozing (#223).

### Changed
- **Toasts and dialogs in Options**: Native alert and confirm boxes are replaced. Delete All (in the snoozed list) and Import ask in a dialog that states the counts. Import results and errors, and a failed Delete All, appear as toasts. Reset default for shortcuts applies at once, and offers Undo when there are saved shortcuts to restore (#225).
- **Minimum Chrome**: Chrome 111 or later is now required, up from 102 (#233).

### Fixed
- **Preset times around DST changes**: Tomorrow, This Evening, This Weekend, Next Monday, In a Week and In a Month use the same wall-time rule as Pick Date, in the Settings timezone on any computer. On a DST change day, a skipped time moves forward by the gap and a repeated time takes the earlier occurrence. A corrupt stored weekend start falls back to Saturday (#222).
- **One Options tab**: The popup's Inbox and Settings buttons reuse an open Options tab instead of opening a new one each time, and the open page follows the switch (#224).

## v0.3.6 - 2026-12-04

### Added
- **Recurring snooze**: Pick Date can repeat a snooze every day, every weekday or every week. The tab reopens on that schedule (once, not once per missed day, after the browser was closed), the list shows the rule, and Stop repeating keeps only the next one (#218).
- **Welcome card**: A first install opens Options with a short guide to snoozing and the global shortcut (#215).
- **Rating request**: After 10 snoozed tabs, Options asks once for a Chrome Web Store rating. The count and the dismissal are kept on this device and nothing is sent (#214).
- **Counts and empty search in Options**: The list shows counts and tells an empty search apart from an empty list (#208).
- **Accessibility**: Icon buttons, group restore and the date picker have accessible names and keyboard access (#211).

### Changed
- **Store name and Japanese listing**: The extension is listed as "Snooooze – Snooze Tabs & Reopen Later", with a Japanese title and summary (#200, #212).
- **Permissions and minimum Chrome**: The unused `activeTab` permission is gone, and Chrome 102 or later is required (#190, #196).
- **Website**: The landing page is rebuilt with its own Japanese page, and the site has a privacy policy (#182, #183).
- **Favicons**: Favicons that Options loads from the web use HTTPS only, with no referrer, and the privacy policy says so (#189).

### Fixed
- **Times in the settings timezone**: Snoozed days, times, popup labels and Pick Date follow the timezone in Settings, including around DST changes (#178, #218).
- **Later today and start/end-day times**: Later today adds one real hour, and start-day/end-day compare minutes, so 8:30 settings no longer skip today's option (#210).
- **Popup shortcuts**: Only keys that work in the popup can be set, the popup acts on the option that has focus, and releasing Shift returns to the chosen scope (#204, #205, #206).
- **Settings saves**: Settings updates are merged and checked in the background, and Options shows failed saves and failed Delete All (#202, #207).
- **Global shortcut in Options**: The shown shortcut refreshes when you return to the Options page (#217).
- **Delete, restore and recovery errors**: Failed deletes, failed group restores and recovered tabs that couldn't be saved are reported in Options instead of looking successful (#179, #195).
- **Options page crash**: A render error now shows a fallback that keeps Export and Delete All (#185).
- **Group restore**: Restoring a group by hand can't race the scheduled restore, and a window that only partly opened is closed (#177).
- **Import**: Imports are always checked, keep only known fields, show their counts in the confirm and are capped at 1,000 tabs (#176, #184, #188).
- **Unsafe saved URLs**: Only http and https tabs can be snoozed or restored, and older saved items outside that list are dropped (#176, #187).
- **Storage recovery**: Recovery merges legacy and backup tabs, a repaired store over the quota still finishes startup, and Delete All removes every copy (#180, #181, #191).
- **Bad times and settings**: Snoozes with an invalid time are rejected, malformed day-time settings fall back to the defaults (#175), and backups rotate oldest-first (#209).
- **Delete button colour**: The hover colour now applies in the vivid and heatmap themes (#203).

## v0.3.5 - 2026-12-02

### Fixed
- **Popup closing without snoozing**: The popup closes only when at least one tab was snoozed. Otherwise it stays open with an error, including for pages that can't be snoozed such as `chrome://` (#165).
- **Duplicate snoozes**: Pressing a snooze shortcut twice no longer snoozes the same tab twice (#166).
- **Popup stuck after no response**: A snooze the background doesn't answer within 10 seconds now shows an error instead of leaving the popup unresponsive (#171).
- **Popup error messages**: Errors match the number of tabs and clear when you switch scope (#173).
- **Shortcuts with modifier keys**: Popup shortcuts are ignored while Ctrl, Cmd or Alt is held, so browser combos like `Cmd+L` no longer snooze tabs (#169).
- **Picking past dates**: The calendar no longer lets you pick a day whose start-day time has passed, which made tabs come straight back (#170).
- **Delete and Undo in Options**: Deleting a snoozed tab takes effect at once and Undo puts it back, so closing the page right after a delete can't lose it or bring it back later (#167, #168).

## v0.3.4 - 2026-11-30

### Fixed
- **Notifications**: Restore-failed, recovery and storage-warning notifications now show. The icon path is resolved against the extension root (#154, #163).
- **Restored tabs reopening**: Restored tabs are cleaned up from the schedule before failure handling runs, so a failing notification can't make them reopen (#154).
- **Options page links**: The popup and notifications open the Options page at its built path (#155).
- **Snoozes not restoring after install/startup**: The restore alarm is ensured on every install and browser start (#158).
- **Restore with no open window**: The restored tab opens in a new window without an extra blank tab (#160).
- **Popup shortcuts**: Shortcuts work immediately after opening the popup (#152).
- **Recovery keeps new snoozes**: Repairing corrupted storage keeps tabs snoozed after the corruption instead of reverting to an older backup (#161).

### Removed
- **Firefox build**: The unsupported Firefox build was dropped (#157).

## v0.3.1 - 2026-01-06

### Fixed
- **Vite Build Warnings**: Resolved mixed static/dynamic imports in `snoozeLogic.ts`.
- **Production Assets**: Fixed asset loading in production builds by configuring correct `base` path in Vite and updating Tailwind content paths.
- **Skipped Tests**: Documented test skipping reasons in `Popup.test.tsx`.

### Removed
- **Dead Code**: Removed unused UI components (`command.tsx`, `popover.tsx`) and dependencies (`@radix-ui/react-popover`, `cmdk`).
- **Unused Constants**: Removed `OTHER_SHORTCUTS` constant.

## v0.3.0 - 2026-01-04

### Added
- **Message Passing Contracts**: New `src/messages.js` centralizes message actions, request validation, handler registry, and `sendMessage()` helper for typed UI/background communication.
- **Chrome API Wrapper**: New `src/utils/ChromeApi.js` provides promise-based wrappers for storage, tabs, windows, notifications, alarms, runtime, and commands with Firefox fallbacks.
- **Schema Versioning**: V2 schema versioning with `SCHEMA_MIGRATIONS` and `ensureValidStorage()` for validation, migration, and repair.
- **StorageService**: Centralized import/export parsing, validation, sanitization, and merge via `src/utils/StorageService.js`, with tests.
- **JSDoc Types**: Core data structures and message contracts documented in `src/types.js` with annotations across logic files.

### Changed
- **Chrome API Adoption**: Background/UI logic now uses `ChromeApi` wrappers for most `chrome.*` calls; event listeners remain direct.
- **Settings/Tab Fetching**: Popup and Options fetch settings and snoozed tabs via background messaging.
- **Import/Export Flow**: Options delegates import/export to `StorageService` and merges against current background data.
- **Startup Recovery**: Invalid V2 storage triggers backup recovery and queues a recovery notification.
- **Time Parsing**: Unified time parsing/fallbacks via `parseTimeString` using `DEFAULT_SETTINGS`.

### Fixed
- **Settings Fallback**: `getTime()` falls back to `DEFAULT_SETTINGS` when `getSettings()` fails.
- **Defensive Storage Access**: `getStorageV2()` always returns safe `items`/`schedule` objects.
- **Schema Detection**: `detectSchemaVersion()` rejects arrays to avoid false V1 detection.
- **Version Preservation**: Sanitization/repair writes preserve the V2 `version` field.

## v0.2.8

### Added
- **Safety Tests**: Added `snoozeLogic.safety.test.js` covering storage persistence order, failure recovery, and restoration safety.
- **Import Repair**: Added ability to "Sanitize & Import" partially valid backup files (e.g., mismatched tab counts).
- **UUIDs**: Implemented UUID-based tab identification for robust restoration and deduplication.

### Changed
- **Safe Snooze**: Changed operations order to save to storage *before* closing tabs. Ensures no data loss if storage write fails.
- **Restoration Safety**: `popCheck` now tracks success per-tab. Only successfully restored tabs are removed from storage; failed tabs (e.g., invalid URLs) are preserved.
- **Documentation**: Comprehensive updates to ADRs, Architecture, and Specs.
- **Landing Page SEO**: Added `rel="noopener noreferrer"` to all external links, enhanced `og:image`/`twitter:image` meta tags, and added canonical link.

### Removed
- **Badge Feature**: Completely removed the experimental badge count (`updateBadge`) to simplify architecture and avoid unnecessary background wake-ups.
- **Open in New Tab**: Removed the `openInNewWindow` setting. Restoration behavior is now strictly determined by the Snooze Scope (Selected Tabs vs. Window).

### Refactored
- **Storage V2**: Completely overhauled storage architecture from time-based arrays to a normalized relational model (`items` map + `schedule` index).
  - Use of UUIDs for all tabs allows robust deduplication and ID-based operations.
  - Automatic migration from legacy schema on startup.
  - Includes backward-compatibility adapter for UI components.
  - Significantly improved data integrity and safety.

### Fixed
- **Bundle Loading**: Configured `"type": "module"` in `manifest.json` to correctly support split chunks (e.g., shared validation logic) in the background service worker, preventing potential loading failures.
- **Restoration Race**: Fixed race condition in `restoreTabs` by properly chaining storage cleanup to the mutex `storageLock`.
- **Storage Lock**: Fixed critical bug where a storage write failure could leave the mutex lock (`storageLock`) in a rejected state, blocking all future operations.
- **Config**: Fixed duplicate `weekend-begin` key in default settings.
- **Critical: Storage Null Checks**: `addSnoozedTab`, `removeSnoozedTabWrapper`, `restoreWindowGroup`, and `removeWindowGroup` now safely handle missing or corrupted storage.
- **Search Filter**: Added `Array.isArray` check in Options page search filter to prevent crashes from malformed storage data.
- **Calendar Keyboard**: Global shortcuts are now correctly disabled when the calendar picker is open.

## v0.2.7

### Added
- **Storage Size Warning**: Warn users when storage usage approaches the 10MB limit.
  - Notification at 80% usage with 24-hour throttle
  - Hysteresis (80%/70%) to prevent repeated warnings
  - In-app Alert banner in Options page
  - Click notification to open Options
  - Firefox graceful fallback (feature disabled silently)


## v0.2.6

### Added
- **Auto Backup Fallback**: Automatic backup and recovery for snoozed tabs storage.
  - 3-generation rotating backups with 2-second debounce
  - Validates data on read and recovers from backup if corrupted
  - Migration creates initial backup for existing users
  - Recovery notification with 5-minute deduplication
- **Validation Utility**: New `src/utils/validation.js` for data integrity checks.

## v0.2.5

### Fixed
- **Service Worker**: Inlined `DEFAULT_SETTINGS` to prevent Vite code-splitting, which caused "Cannot use import statement outside a module" error.

## v0.2.4

### Changed
- **Default Settings**: Updated to 8:00 AM / 5:00 PM (previously 9:00 AM / 6:00 PM).
- **Centralized Config**: Moved `DEFAULT_SETTINGS` to `constants.js` (shared by `snoozeLogic.js` and `timeUtils.js`).
- **Code Quality**: Replaced all `var` with `const`/`let` in `snoozeLogic.js`.

### Removed
- **Unused Setting**: Removed vestigial "Later Today" time setting key (was unused, defaulted to +1 hour).

### Refactored
- **Helper Function**: Extracted `getTabsByGroupId()` to reduce code duplication.
- **Synchronous Fix**: Removed incorrect `async` from `removeSnoozedTab()` (it was synchronous).
- **Comments**: Fixed duplicate comment numbering and added clarifying comments for mutex pattern.

## v0.2.3 - 2025-12-27

### Added
- **Refactoring**: Consolidated storage helper functions in `snoozeLogic.js` (exported and shared with `serviceWorker.js`).
- **Tests**: Added `storageHelpers.test.js` with 5 new tests for storage functions.
- **Dynamic Labels**: "Tomorrow" becomes "This morning" (early hours) and "This weekend" becomes "Next weekend" (during weekend).

### Changed
- **DatePicker**: Calendar now starts on Monday (`weekStartsOn=1`).
- **Scope Preservation**: Shift+P now correctly preserves window scope when snoozing via DatePicker (`calendarScope` state).
- **Package Manager**: Migrated from `npm` to `pnpm`.
- **Timezone**: Automates timezone detection using `Intl.DateTimeFormat`, removed manual selection UI.
- **Default Times**: Changed default `start-day` to 8:00 AM (was 9:00 AM) and `end-day` to 5:00 PM (was 6:00 PM).
- **Pick Date**: Now defaults to `start-day` time instead of hardcoded 9:00 AM.
- **This Weekend**: Now uses `start-day` time instead of separate `start-weekend` time.

### Removed
- **Unused Code**: Removed `storage.js` (dead code).
- **Unused Time Keys**: Removed internal time options (`next-week`, `next-month`, `day-after-tomorrow`, `2-days-morning`, `2-days-evening`, `someday`) from `timeUtils.js`.
- **Debug Code**: Removed `console.log` statements and duplicate `setBadgeBackgroundColor` call.
- **Delete Confirmation**: Removed confirmation dialog for single window group deletion.
- **Tomorrow Evening**: Removed "Tomorrow Evening" option to simplify choices.

## v0.2.2 - 2025-12-22

### Added
- **Appearance Settings**: Visual theme selection (Default, Vivid, Warm Heatmap).
- **Dynamic Theming**: UI colors now reflect the selected theme.
- **Global Shortcut UI**: View/configure global extension shortcut in Options.
- **Refactoring**: Split `Options.jsx` into smaller components.

### Changed
- **Options Layout**: Fixed panel width to prevent layout shifts.

## v0.1.0 - 2025-12-16

### Added
- **Landing Page**: New "How to Use" section, mobile optimizations, and Intercom integration.
- **Website Link**: Added link to official GitHub Pages site in README and Options.
- **Mobile Optimization**: Improved Hero section layout for small screens (<480px).
- **Direct Restoration**: Tabs now restore automatically without notifications.
- **Manual Check (Dev)**: Added (and later removed) debug tools for restoration testing.
- **Snoozed Search**: Added real-time search filtering for snoozed tabs with space/comma-delimited multi-keyword support.
- **Pick Date Shortcut**: Added "Pick Date" to configurable keyboard shortcuts in Settings.
- **Snoozed Button**: Added "Snoozed" button to Popup header with count badge (displays 999+ for large counts).
- **Shift+Shortcut**: Hold Shift while pressing shortcuts to snooze entire window instead of selected tabs.

### Changed
- **Version**: Bumped to v0.1.0 Beta for Chrome Web Store release.
- **Footer**: Refined copyright text size on landing page.
- **Timezone Combobox**: Replaced dropdown with searchable city selection (e.g., "New York", "Tokyo").
- **DST Support**: Integrated `date-fns-tz` for accurate Daylight Saving Time calculations and display.
- **Dynamic Offsets**: Timezone list now maps current GMT offsets (e.g., `(GMT +9:00)`).
- **Export/Import**: Export and import snoozed tabs in OneTab-compatible format (`URL | Title`).
- **Overdue Restoration**: Tabs past their scheduled snooze time are now restored immediately on browser startup.
- **Settings Layout**: Morning, Evening, and Timezone settings are now on a single row.
- **Popup Scope UI**: Reduced button size, added "Default" / "Hold Shift" labels under scope selection.
- **Popup Title**: Changed to "Snooooze" with playful branding.
- **Settings Button**: Now opens directly to the Settings tab (using URL hash).
- **UI Refresh**: Applied "Neo Carbon" dark theme for modern aesthetic.
- **SelectLabel Styling**: Darkened timezone group labels for better visual hierarchy.
- **Shortcuts**: Reverted default shortcut to `Command + Period` (Mac) / `Ctrl + Period` (Win/Linux).
- **Export/Import**: Reverted buttons to `Secondary` style.
- **Options Layout**: Restored horizontal layout for Data Management buttons.
- **Hotkeys**: Simplified from dual (number+letter) to single letter shortcuts (L, E, T, S, N, W, M, P).
- **Calendar UI**: Replaced Popover with a custom modal overlay for better visibility and focus management.
- **Calendar Logic**: Implemented `captionLayout="dropdown-buttons"` with a custom Shadcn-compatible Dropdown component for intuitive year/month navigation.
- **Calendar Escape**: Pressing Escape now closes only the calendar, not the entire popup.
- **Options Layout**: Refined "Snooze Timing" into "Start Day" and "End Day" rows, and aligned "Keyboard Shortcuts" for consistent UI flow.
- **ShortcutEditor**: Added icons with colors matching Popup styling to the Keyboard Shortcuts section.

### Removed
- **Badge Count**: Removed unread badge count from extension icon.
- **Radio Indicators**: Visually hidden radio buttons in scope selection (functionality preserved).
- **Notifications**: Removed notification-based restoration logic.
- **OneTab Support**: Export/Import now uses JSON format to preserve timestamps.
- **Debug UI**: Removed "Check Now" button.

### Fixed
- **Race Condition**: Fixed data loss when snoozing multiple tabs simultaneously.
