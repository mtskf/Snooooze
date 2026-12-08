# Functional Specifications

> Feature requirements for product/QA (user behavior, timing, constraints)

## Terminology

| Term | Definition |
|------|------------|
| Snooze | Close tab(s), schedule restoration |
| Restore | Reopen snoozed tab at scheduled time |
| Scope | "Selected Tabs" (highlighted) or "Current Window" |
| Window Group | Tabs snoozed together with shared `groupId` |
| Repeat | A rule on a snoozed tab (weekdays + time of day) that reschedules it after each restore instead of removing it |

## Snooze

**URL Validation:**

- Only `http:` and `https:` URLs can be snoozed; others (e.g., `chrome://`, `chrome-extension://`, `javascript:`, `data:`, `ftp:`) are skipped
- Tab remains open if URL is not restorable

**Popup after snooze:**

- Closes only when at least one tab in scope was snoozed
- If none were (all failed, or only restricted URLs), stays open with an error message so the user can retry
- While a snooze is in flight, further snooze input (clicks or shortcut keys) is ignored, so a tab is sent once
- A tab whose snooze gets no answer from the service worker within 10 s counts as failed, so a stuck worker can't leave the popup ignoring input. The popup shows a "not responding" error and never resends that tab: the worker may still store the first message, and a resend would store the tab twice

**Timing:**

All times use user's timezone (settings → system fallback).
A `start-day` / `end-day` value that is not a valid `h:mm AM|PM` time falls back to its default below.

**Day-of-week reference**: Uses JavaScript `Date.getDay()` convention (0=Sunday, 6=Saturday)

| Option | Logic | Default |
|--------|-------|---------|
| Later Today | Now + 1 real hour, seconds dropped (a DST change does not stretch or shrink it) | - |
| This Evening | Today at `end-day` <br> Hidden from `end-day` on | 5:00 PM |
| Tomorrow | Tomorrow at `start-day` <br> Exception: Before `start-day` → today ("This morning") | 8:00 AM |
| This Weekend | Next `weekend-begin` at `start-day` | Sat 8:00 AM |
| Next Monday | Next Mon at `start-day` | 8:00 AM |
| In a Week | +7 days at `start-day` | 8:00 AM |
| In a Month | +1 month at `start-day` | 8:00 AM |
| Pick Date | Selected date at `start-day` <br> Past days, and today once `start-day` has passed, can't be picked | 8:00 AM |

**Early Morning Exception**: While today's `start-day` (default 8AM) is still strictly in the future, "Tomorrow" uses today's date → displays "This morning". The cutoff is today's `start-day` resolved to an instant (DST rule below), the same test Pick Date uses to offer today; on an ordinary day, with `start-day` 8:30 AM, 8:15 is still early morning and snoozes to today's 8:30. This Evening is hidden at or after today's `end-day` resolved the same way.

**Restore time on each row**: once settings load, each Popup row shows when it restores, in the settings timezone and computed exactly as a click snoozes: the time alone today (`4:00 PM`), the short weekday within six days (`Tue 8:00 AM`), the date from a week on (`Jan 12, 8:00 AM`). Pick Date shows `at <start-day>`. Shown in the user's locale. A click snoozes with the settings the rows were drawn from (no second read) and the clock at the click; the rows and labels redraw at each minute, so an open popup crosses start-day and end-day with them. A click whose row no longer holds (just after a minute or a cutoff, before the redraw: Later today has moved on, This morning is now tomorrow's, This evening has passed) redraws the rows instead of snoozing; an unchanged row snoozes. Snoozing at the redrawn time takes a fresh press: a held shortcut key or Enter acts once. If the redraw removes the row that has focus, focus moves to the first row; focus the user had moved elsewhere is left alone. Until settings load, the rows show no time and only Later today, which needs no settings, acts on a click (keys stay unbound until then).

**DST in presets, Pick Date and Repeat**: a wall time (every option except Later Today) on a DST change day resolves the same on every host, whatever the system timezone: in a repeated hour (fold) the earlier reading wins, and a skipped time (gap) is shifted forward by the gap (New York 2026-03-08 2:30 AM → 3:30 AM EDT).

## Repeat

- Pick Date has a Repeat choice above the calendar: Don't repeat (default, reset each time the calendar opens), Every day, Every weekday (Mon–Fri), Every week (on the picked day's weekday). The time of day is `start-day` when the snooze is made; later changes to `start-day` do not move it
- First time: the first occurrence on or after the picked day that is still ahead, so "Every weekday" with a Saturday picked starts on Monday. The calendar still disables days by the picked day itself (today is disabled once its `start-day` has passed, even when the first occurrence would fall later): intended, conservative
- Each occurrence is that wall-clock time in the settings timezone, read when it is computed, so a DST change keeps the time of day (fold/gap rule above)
- After a successful restore (alarm or manual) the same item moves to the first occurrence strictly after the later of now and its own `popTime`. No catch-up: a browser closed for days opens the tab once. An early manual Restore consumes the occurrence it was waiting for, so the series never starts before the chosen date
- If storage is so full that the next occurrences can't be saved even as a patch, the opened repeating tabs are removed (the series ends) rather than reopening every minute (see Recovery)
- A failed automatic restore is retried +5 min like any other and keeps the rule; the next occurrence after a success uses the rule's time, not the retried one. A failed manual Restore changes nothing: `popTime` and the rule stay as they were, and Options shows the error toast
- Options shows a repeat icon and the rule ("Every weekday", "Every Monday") next to the time, on the tab row or on the group header. Opening a repeating tab from its link leaves it snoozed (a one-shot is still removed)
- Stop repeating (on a repeating tab, or on a group header for every stored member of the group, whatever the search shows) removes the rule and keeps the next occurrence as a one-shot snooze. Delete removes the series
- The rule is per item. A group whose members differ (only reachable by import) shows "Some tabs repeat"; restoring it reschedules the repeating members and removes the others
- Import and export carry the rule. Files and data without it are one-shot, as before. An invalid rule in storage triggers the usual repair (with the recovery notice) and the tab is kept as a one-shot; an invalid rule in an imported file is dropped the same way

## Scope & Shortcuts

**Scope:**

- **Selected Tabs**: Highlighted tabs, no `groupId` → restore in last-focused window
- **Current Window**: All tabs, shared `groupId` → restore in new window

**Keyboard:**

- Single key (e.g., `T`) → Snooze selected tabs
- `Shift` + key → Snooze entire window
- Holding `Shift` shows the window scope; releasing it returns to the scope chosen before
- `Shift + P` or window scope → DatePicker preserves scope
- `↑` / `↓` move real focus through the options (one Tab stop that remembers the last option); `Enter` / `Space` act on whatever has focus, so Tab and the arrows never disagree
- Any key with `Ctrl` / `Cmd` / `Alt` held → ignored (left to the browser/OS)
- `Esc` closes the popup; with the DatePicker open it closes only the DatePicker (a dialog that keeps Tab inside it) and focus returns to Pick Date
- Customizable in Options UI: letters and digits only, so every key works bare and with `Shift` (symbols are `Shift` + digit; `Space` activates the focused option)
- Digit keys also match by key position, so `Shift` + digit works whatever symbol the layout types (a shortcut saved as the typed symbol still wins). The Settings key is the exception: it matches only the typed key and never stops the fallback, so Pick Date or Inbox on that digit wins over Settings on its symbol
- When stored shortcuts give two actions the same key (the editor refuses this, but storage and imports can hold it), Pick Date wins, then Inbox, then Settings, then the snooze options in list order

## Restore

- Alarm every 1 min + on install/startup
- Skip if offline or already restoring
- Find due items: `popTime < now` (scheduled time must be in the past)
- Restore grouped tabs → new window | ungrouped → last-focused window (fallback: new window)
- Retry 3x with 200ms intervals
- Failed tabs → Save to session storage, reschedule +5min, show notification
- Manual group restore ("Restore" on a window group) opens every stored member of the group and is bound to the occurrence shown: the page sends the earliest `popTime` among them, and if an automatic restore ran first and moved or removed the group, nothing opens. So an alarm and a click for the same occurrence open one window. On failure the partial window is closed, the group stays snoozed and Options shows an error toast

## UI Themes

Defined in `snoozeOptions.ts`, with the snooze options themselves (resolved by `getColorScheme`):

- **Default**: Blue/Indigo monochrome
- **Vivid**: Semantic colors (Tomorrow=Blue, Weekend=Green)
- **Heatmap**: Urgency colors (Later Today=Red, Tomorrow=Orange)

## Data Integrity

**Backup:**

- 3 rotating backups: `snoozedTabs_backup_<ts>`. The oldest is removed before the new one is written, so rotation still works when storage only fits the current three
- Debounced 2s
- Validates before backup
- Only favicons the list can show (`https:`, `chrome-extension:`) are stored. Others, often large `data:` URIs, are dropped on snooze, import and recovery, and startup removes any already stored
- Delete All empties the store and removes every backup and legacy key before it reports success, so no recovery brings a cleared tab back; a backup scheduled before it is dropped

**Recovery:**

- Every read of `snoooze_v2` (startup, UI, alarm, writers) validates it under the storage lock and repairs or migrates it first, so the first writer, not only startup, builds on the right data:
  - An absent key with no legacy data and no backup tab is a fresh install: nothing is written. An absent key with a backup tab is recovered from the backup (whole-backup fallback below, with notice)
  - No V2 data (absent or empty) next to legacy `snoozedTabs`: the legacy tabs are migrated and merged with the whole-backup candidate (legacy wins an ID clash), then removed once the V2 store is saved (no archive copy is kept; startup deletes `snoozedTabs_legacy_backup` left by 0.3.5 and earlier). Neither source is a superset: legacy is written again only after the V2 migration removed it, and backups hold tabs snoozed under V2. A notice is shown only if the backup had a tab, and its count is the merged total
  - Any other invalid value is corruption and is repaired
- Valid means every item has a restorable URL (the snooze allowlist above, so items saved by 0.3.5 and earlier with another scheme are dropped by the repair, with the recovery notice), a valid `popTime` (non-negative integer within the Date range) and is listed exactly once in `schedule`, under `String(popTime)`; `schedule` is an index derived from item `popTime`
- If invalid and `items` is a map → keep the current valid items, take a backup copy only for current items that are broken, rebuild `schedule` from `popTime`. Tabs snoozed after the corruption are kept; items not in current data are not brought back
- If `items` is unusable → whole-backup fallback (valid → sanitized with most items → empty reset)
- `ensureValidStorage` sanitizes invalid entries
- `snooze` rejects an invalid `popTime` before saving or closing the tab
- Recovered data is always written as V2 (its maps are valid V2). The repaired store is backed up like any other write, and the recovery is announced once it is first saved, by the repair write or by a later write (snooze, deletion, Undo, import, restore cleanup, stop repeating) if the repair write failed
- If the repaired store doesn't fit in storage, every write applies just its own change to the stored items as they are: deletions and restore cleanup remove items, and snoozes, failed-restore reschedules, restore cleanup's repeat reschedules, stop repeating, Undo and import add or update them. The stored schedule is left alone, so the next read repairs it again and each item is restored at its `popTime`. Such a write neither announces the recovery nor queues a backup, so a tab snoozed meanwhile has no backup copy until the repair is saved. It is rejected only if even that change doesn't fit, or if the stored items are unusable (whole-backup recovery); a rejected snooze leaves its tab open
- Restore cleanup patches the same way even when the stored value is valid: moving repeating tabs to their next occurrences can add schedule buckets, and a valid store at the quota could then not save the move, so the tabs would reopen on every alarm. That patch also drops the stored schedule, so moved items that grew (e.g. from `popTime` 0) still fit; the next read rebuilds it from the items (each at its new `popTime`), and the recovery notice shows once that repair is saved. When storage is so full that even the patched next times don't fit, the opened repeating tabs are removed (the series ends), so they never reopen every minute. This happens only for a quota failure; any other write failure leaves them due, and the next alarm retries them
- While a whole-backup recovery is unsaved, nothing is restored from it (alarm or manual; a manual group restore reports the failure) and deletions fail. Options lists the recovered tabs with a banner saying they aren't saved and how to keep them (Export, Delete All, then import the file); Export includes them
- Startup never stops on a storage write failure (e.g. the repair or the default settings over the quota): it retries an unsaved repair once, then still runs the overdue check 1 second later and the recovery notice check
- Notify user with recovered item count on boot or by a popCheck alarm. The alarm checks after its own restores finish, so a slow restore can push the notice to the next alarm (5-min cooldown for recovery notifications)

**Import:**

- Reject future schema versions (> current version)
- Every imported item is checked, even when the file is well-formed: items with an invalid structure or a non-restorable URL are dropped
- Regenerate UUIDs on collision
- Merge with existing data (no overwrite)
- At most 1,000 tabs (after the checks above) per import; a larger file is rejected before anything is saved, with the reason shown
- Before saving, a confirmation dialog states how many tabs will be added and how many are already due (`popTime` passed), since those all open at the next popCheck (within a minute)

## Storage & UI Features

**Storage Warning:**

- Warning: 8MB (80%), Clear: 7MB (70%) - hysteresis pattern
- Notify once per 24h (separate cooldown from recovery notifications)
- In-app banner in Options

**UI Features:**

- The popup's Inbox and Settings buttons (and keys) share one Options tab: an open one is brought forward and switched to that tab by its hash (`#snoozed-tabs` / `#settings`, keeping any query), otherwise a new one opens there. The page follows hash changes and writes the selected tab back to the hash. A second press before the first open finishes never opens a second tab: inside one popup the opens run in turn, and if the toolbar popup closes after the first open, the second press is dropped
- Search/filter snoozed items (by title/URL). `/` focuses the search box (unless typing in a field or a dialog is open); `Esc` in it clears the query
- The list heading shows the total (`Snoozed · 23`), or matches out of the total while searching (`4 of 23`); each day heading shows its tab count, window-group tabs included
- An empty list says why: "No snoozed tabs." when nothing is snoozed, or `No tabs match "<query>".` with a Clear search button when the search hides everything
- Failed restore dialog (session storage → Options)
- Undo delete (via `useUndoDelete`): delete is immediate; Undo in the 5s toast re-inserts the items with their original id, popTime and group (an overdue popTime restores on the next alarm). A failed delete replaces the Undo toast with an error
- Clear all, after a dialog that states how many tabs will be deleted (the snoozed list; the error fallback below cannot know the count); a failure is reported in an error toast, never silent like a cancel
- A setting that fails to save goes back to its previous value on screen and shows an error toast
- Review request, asked once: after 10 saved snoozes (counted per tab, on this device only, in the `reviewPrompt` key; nothing is sent), Options shows a small banner linking to the store's reviews. Following the link (a click or middle-click) or closing it stores `'done'`, and it never shows again; the banner hides only once that write succeeds (a failed write shows an error toast and leaves it up). An open Options page follows the stored value, and if the banner had focus when it hides, focus moves to the selected tab. Edge shows no banner until its listing exists (`storeReviewLink` in `src/utils/browser.ts`)
- Welcome, first install only: `runtime.onInstalled` with `reason === "install"` opens Options at `?welcome`, which shows a card above the tabs (the snooze loop in three steps, the global shortcut, or the puzzle-piece menu when `commands.getAll` reports none; step 1 always starts on a web page, since the popup cannot snooze the extension page, and Open Settings). Updates (extension, Chrome or shared module) never open it. Got it hides the card and drops `?welcome`, so a reload does not bring it back; focus moves to the selected tab. Nothing is stored
- The global shortcut in Settings and the welcome card is what `commands.getAll` reports for `_execute_action`. When there is none (empty, or the command is missing), Settings shows "Not set" and the welcome card gives the puzzle-piece step instead. Options reads it on load and again each time the page becomes visible, so a shortcut set on the browser's shortcuts page (opened in another tab by that button) shows on return. A failed read keeps what is shown
- If the Options page fails to render (e.g. a damaged stored item), it shows an error notice with Export and Delete All instead of a blank page. Its Delete All asks for confirmation without a count, because the stored data could not be read. After Delete All succeeds, the page renders again
