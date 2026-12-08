# Architecture

> Implementation details (structure, algorithms, data flow, invariants)

## Stack

- Runtime: Service Worker (no DOM API)
- UI: React 19 + TypeScript
- Styling: Tailwind CSS + shadcn/ui
- Build: Vite
- Storage: chrome.storage.local + chrome.storage.session (for failed tabs)
- Testing: Vitest

## Data Model

### `snoooze_v2`

```typescript
interface StorageV2 {
  version: 2;
  items: Record<string, SnoozedItemV2>;   // UUID → Item
  schedule: Record<string, string[]>;      // timestamp → [UUID, ...]
}

interface SnoozedItemV2 {
  id: string;                              // UUID
  url: string;
  title?: string;
  favicon?: string | null;                 // https:/chrome-extension: only (isDisplayableFavicon)
  popTime: number;                         // Restore timestamp (ms)
  creationTime: number;
  groupId?: string | null;                 // Window group UUID
  index?: number;
  repeat?: { days: number[]; minute: number }; // Weekly rule (ADR-034): weekdays 0-6 ascending, minutes since midnight
}
```

`repeat` is optional and additive (no version bump). `validateSnoozedTabsV2` checks it per item (`isValidRepeat`), but `validateTabEntry` does not, so a bad rule fails the store and the repair keeps the tab: `normalizeItem` copies `repeat` only when valid.

### Settings

```typescript
interface Settings {
  "start-day": string;                     // "8:00 AM"
  "end-day": string;                       // "5:00 PM"
  "week-begin": number;                    // 0=Sunday, 6=Saturday
  "weekend-begin": number;                 // 0-6
  timezone?: string;                       // IANA timezone
  shortcuts?: Record<string, string[]>;
  appearance?: 'default' | 'vivid' | 'heatmap';
}
```

Saving: the options page sends only the changed field (`setSettings`), and for shortcuts only the changed action. The service worker validates it (`validateSettingsPatch`), then merges it into the stored settings in a queue (`mergeSettings`: shortcuts merge one level deeper), so a page whose settings load failed cannot wipe the rest. Shortcuts Reset is its own operation: `resetShortcuts` removes the stored `shortcuts` field (absent means the defaults everywhere) and returns a token; the removed field stays in the service worker. Undo (`restoreShortcuts`) sends the token and puts the field back exactly, but only for the token still on offer: a reset that removes a stored field issues a new token and so invalidates the older one, a reset with nothing stored writes nothing and returns the token still on offer (or null: no Undo is shown), and any shortcut write invalidates it, from any Options page. A service worker restart also drops it.

## Core Flows

(Terminology: see SPEC.md § Terminology)

### Snooze

1. Calculate `popTime` (timeUtils.ts)
2. Validate URL (`isRestorableUrl`: http / https only)
3. Generate UUID, save to storage
4. **After save succeeds** → close tab
5. Count it for the one-time review request (`countSnoozeForReviewPrompt`, `reviewPrompt` key, outside `snoooze_v2`; best effort, never fails the snooze)

**Safety**: Tabs NEVER closed before storage write succeeds.

### Restore

1. Alarm fires every 1min + on install/startup
2. Skip if offline or already restoring
3. Find due items (`popTime < now`)
4. **Group by `groupId`**:
   - Grouped tabs → open new window with all URLs together
   - Ungrouped tabs → add to last-focused window (create new if unavailable)
5. **Retry**: 3x per tab/group (200ms intervals)
6. **Success** → `completeRestore(ids)` (runs in `finally`, before failure handling — a restored tab left in storage would be reopened by the next alarm). Under `storageLock` it reads each item still stored: with `repeat` it moves to `nextOccurrence(repeat, max(now, popTime), tz)` (one `now` per batch, settings timezone; a throw falls back to removal), otherwise it is removed. Manual group restore uses it too
7. **Failure** (after 3 retries):
   - Save to session storage (`failedRestoreTabs`)
   - Reschedule +5min (update popTime in storage)
   - Show notification with click → Options dialog
   - Existing 1-min alarm will detect rescheduled items

### Delete & Undo (Options)

1. Delete sends `REMOVE_SNOOZED_TAB` / `REMOVE_WINDOW_GROUP` at once; the list refreshes from `storage.onChanged`
2. A 5s toast offers Undo, which sends `REINSERT_SNOOZED_ITEMS` with the deleted items
3. `reinsertSnoozedItems` puts them back unchanged (id, popTime, groupId, index) under `storageLock`, skipping ids already stored; an overdue popTime is restored by the next alarm

**Why not defer the delete to the toast closing**: a message sent while the page is torn down is dropped when the service worker is asleep, so nothing may depend on the page staying alive (ADR-030).

### Stop Repeating (Options)

1. "Stop repeating" sends `STOP_REPEATING` with a tab's id, or every stored id of the group (from unfiltered data)
2. `stopRepeating(ids)` deletes `repeat` from each stored item under `storageLock` and saves; `popTime` stays, so the item becomes a one-shot at its next occurrence. Rejects on write failure (the page shows an error toast)

### Backup & Recovery

**Backup**:

- Auto-save on write (debounced 2s)
- Rotate: keep 3 latest backups, removing the oldest before writing the new one (writing first fails near the quota)
- Validates before backup (skip if invalid)

**Schedule is derived**: `item.popTime` is the source of truth. `validateSnoozedTabsV2` requires each item to be listed exactly once under `String(popTime)`; `sanitizeSnoozedTabsV2` and the V1 migration rebuild `schedule` with `buildSchedule(items)` instead of trusting stored bucket keys.

**Recovery** (`chooseRecoveredData`):

1. **Current data first** (when `items` is a map): sanitized current items, plus the newest backup copy of any current item that sanitizing dropped; `schedule` rebuilt. Keeps tabs snoozed after the corruption (no backup has them)
2. Otherwise **fully valid** backup (passes `validateSnoozedTabsV2`)
3. **Best sanitized** backup (most items after sanitization)
4. **Empty reset** (no recoverable data)

**Trigger**: every read of `snoooze_v2` goes through `getStorageV2` under `storageLock` (writers, `getSnoozedTabsV2`, `popCheck`'s read, `initStorage`). `getStorageV2` owns all normalisation. If the stored value fails validation it is repaired, and no V2 data next to legacy `snoozedTabs` is migrated there, merged with the backup's tabs. This happens before anything builds on it, so no writer can drop backup tabs and no concurrent snooze is overwritten

- **Repair over the quota**: writers save through `saveChanges(v2Data, changedIds)`. If the full save fails while the stored value is invalid with a usable `items` map, only the changed items are upserted into (or deleted from) the stored `items`; the stored `schedule` is untouched, so the value stays invalid and the next read rebuilds the schedule from `items`. Restore cleanup (`completeRestore`) passes `patchValid`, so it patches a valid stored value too, and writes `schedule: {}` (rebuilt from `items` on the next read) to reclaim its bytes: rescheduling repeating items can grow the store past the quota (new buckets, and longer items when `popTime` was 0), and an uncommitted cleanup would reopen the tabs on every alarm. When storage is so full that even the patched next times don't fit, `completeRestore` removes every restored item instead (the series ends; only for a quota error, any other failure rethrows and the items stay due), which only shrinks the store, so the opened tabs never reopen every minute
- **Unsaved whole-backup repair**: if the stored `items` is unusable, a failed repair write is kept in `unrestorableRepairs`. `popCheck` and `restoreWindowGroup` open nothing from it (the manual restore rejects), deletions reject, and `getSnoozedTabsV2` returns it with `unsaved: true` so Options shows a banner. `getExportData` returns the data without the flag. Writers mutate the object `getStorageV2` returned (import too), so the first write that saves a repair finds it in `unsavedRepairs` and queues the recovery notice
- Queue `pendingRecoveryNotification` with tab count; shown on boot or by the next `popCheck` alarm
- Recovery notification: 5-min cooldown
- Storage warning notification: 24-hour cooldown (separate)

### Migration & Import

**V1→V2**: `ensureValidStorage` sanitizes, preserves valid entries

**Import**:

- Reject future schema versions (> current version)
- Regenerate UUIDs on collision
- Always sanitized (`sanitizeSnoozedTabsV2`): drops invalid items and non-restorable URLs, rebuilds each kept item from its known fields (`normalizeItem`: unknown fields and wrongly typed optional fields are dropped, title is capped, an invalid `repeat` is dropped and the tab kept as a one-shot), rebuilds the schedule
- Merge with existing data (no overwrite)
- Capped at `MAX_IMPORT_ITEMS` (1,000) after sanitizing. The options page first sends `importTabs` with `dryRun: true`, which runs the same checks and returns `addedCount` / `dueCount` without saving, and shows those counts in a confirmation dialog before the real import

## Concurrency Control

### Storage Mutex (Promise Chain)

Used for: snooze, restore (read and cleanup), import, manual remove, undo reinsert, stop repeating

```typescript
let storageLock = Promise.resolve();

const task = storageLock.then(async () => {
  const data = await getStorageV2();
  // modify...
  await saveStorageV2(data);
});
storageLock = task.catch(() => {});
await task;
```

### Backup Debounce (Separate Timer)

- Scheduled after storage write succeeds
- Debounced 2 seconds (avoid rapid cascading)
- Runs outside storageLock (non-blocking)

### Restore Lock

- `withRestoreLock` (promise chain) runs popCheck and the manual group restore (`restoreWindowGroup(groupId, popTime)`) one at a time, so a group both pick up opens once: the second re-reads storage and finds it removed or moved to another popTime. The manual restore opens only when the stored members' earliest `popTime` equals the one the page sent
- popCheck skips while any restore is pending (the 1-min alarm runs it again); a manual restore waits its turn
- Both open groups via `openGroupWindow` (3x retry); a window missing tabs is closed, and a manual failure leaves the group snoozed

## Key Files

```
src/
├── background/
│   ├── serviceWorker.ts      # onInstalled, onStartup, alarm
│   ├── snoozeLogic.ts        # Core logic, mutex
│   └── schemaVersioning.ts   # V1→V2, sanitize
├── popup/Popup.tsx           # Snooze UI
├── options/
│   ├── Options.tsx           # Settings, list
│   └── OptionsErrorBoundary.tsx # Render-error fallback: Export + Delete All
├── utils/
│   ├── ChromeApi.ts          # Promise-based wrappers
│   ├── timeUtils.ts          # Time calculations
│   ├── validation.ts         # isRestorableUrl
│   └── StorageService.ts     # Import/export
├── messages.ts               # IPC contract
└── types.ts                  # Interfaces
```

## Critical Constraints

- **No DOM API** in Service Worker
- **Minimum Chrome 111** (`minimum_chrome_version` in `public/manifest.json`): Tailwind 4's CSS needs 111 (`color-mix()` for opacity modifiers such as `bg-primary/90`, the `translate` property), `chrome.storage.session` 102, `structuredClone` 98, `Object.hasOwn` 93. Raise it when `src` starts using a newer API
- **Storage quota**: 10MB limit, warn at 8MB (80% threshold)
- **URL validation**: Allowlist `RESTORABLE_PROTOCOLS` (http / https), not a blocklist. `validateTabEntry` checks it too, so stored data saved under the old blocklist fails validation and is repaired on read
- **Tab close safety**: Always save first
- **Restore retry**: 3x before reschedule
