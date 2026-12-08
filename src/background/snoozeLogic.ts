/**
 * Snooze Logic
 *
 * Core business logic for snoozing and restoring tabs.
 */

import type { ImportTabsResponse, Repeat, SnoozedItemV2, StorageV2, SnoozedTabsResponse, Settings } from '../types';
import { generateUUID } from '../utils/uuid';
import { storage, tabs, windows, notifications, runtime } from '../utils/ChromeApi';
import { validateSnoozedTabsV2, normalizeItem, sanitizeSnoozedTabsV2, isRestorableUrl, isValidPopTime, isValidRepeat, buildSchedule, isPlainObject, validateSettingsPatch, isDisplayableFavicon } from '../utils/validation';
import { DEFAULT_SETTINGS, NOTIFICATION_ICON_URL, BACKUP_COUNT, BACKUP_DEBOUNCE_MS, BACKUP_PREFIX, WARNING_THRESHOLD, CLEAR_THRESHOLD, THROTTLE_MS } from '../utils/constants';
import { getSettingsWithDefaults, mergeSettings } from '../utils/settingsHelper';
import { countSnoozeForReviewPrompt } from '../utils/reviewPrompt';
import { ensureValidStorage, detectSchemaVersion, runMigrations, CURRENT_SCHEMA_VERSION } from './schemaVersioning';
import { nextOccurrence, resolveTimezone } from '../utils/timeUtils';

// Backup configuration
let backupTimer: ReturnType<typeof setTimeout> | null = null;
// Bumped by Delete All: a backup scheduled before it must not write the cleared tabs back
let backupGeneration = 0;
// Copy of the V1 data that 0.3.5 and earlier kept after migrating it. Nothing reads it, so it
// only kept deleted URLs on disk: startup and Delete All remove it.
const LEGACY_ARCHIVE_KEY = 'snoozedTabs_legacy_backup';

/**
 * Check storage size and warn user if approaching limit.
 */
export async function checkStorageSize(): Promise<void> {
  try {
    const bytesUsed = await storage.getBytesInUse(null);
    const storageData = await storage.getLocal(['sizeWarningActive', 'lastSizeWarningAt']);
    const wasActive = (storageData.sizeWarningActive as boolean) || false;

    // If the size could not be read (returns 0), clear any existing warning and skip check
    if (bytesUsed === 0) {
      if (wasActive) {
        await storage.setLocal({ sizeWarningActive: false });
      }
      return;
    }

    const lastWarningAt = storageData.lastSizeWarningAt as number | undefined;
    const now = Date.now();

    let shouldBeActive = wasActive;

    if (bytesUsed > WARNING_THRESHOLD) {
      shouldBeActive = true;
    } else if (bytesUsed < CLEAR_THRESHOLD) {
      shouldBeActive = false;
    }

    if (shouldBeActive !== wasActive) {
      await storage.setLocal({ sizeWarningActive: shouldBeActive });
    }

    if (shouldBeActive && !wasActive) {
      const shouldNotify = !lastWarningAt || (now - lastWarningAt) > THROTTLE_MS;
      if (shouldNotify) {
        await notifications.create('storage-warning', {
          type: 'basic',
          iconUrl: runtime.getURL(NOTIFICATION_ICON_URL),
          title: 'Snooooze storage is almost full',
          message: 'Open Snoozed list to delete or restore old tabs.',
          priority: 1
        });
        await storage.setLocal({ lastSizeWarningAt: now });
      }
    }
  } catch (e) {
    console.warn('Storage size check failed:', e);
  }
}

// --- V2 Storage Accessors (Internal) ---

// Repaired stores not yet saved, with the tab count recovered: the write that first saves one
// announces it (the count is fixed at repair time, before callers remove restored tabs)
const unsavedRepairs = new WeakMap<StorageV2, number>();
// Unsaved repairs that removals cannot shrink in storage (stored items unusable). Restoring from
// one would reopen the same tabs every alarm, since its cleanup never commits.
const unrestorableRepairs = new WeakSet<StorageV2>();

/**
 * Reads V2 storage, first repairing it or migrating legacy V1 data if needed.
 * Caller must hold storageLock. Every read goes through here, so no writer builds on
 * corrupt or unmigrated data, and the alarm restores by item popTime.
 */
async function getStorageV2(): Promise<StorageV2> {
  const stored = await storage.getLocal(['snoooze_v2', 'snoozedTabs']);
  const raw = stored.snoooze_v2;

  if (validateSnoozedTabsV2(raw).valid) {
    const data = raw as StorageV2;
    return { ...data, version: data.version || CURRENT_SCHEMA_VERSION };
  }
  // With no usable items map in current data, this is the whole-backup candidate
  const recovered = chooseRecoveredData(await storage.getLocal(null));

  // No V2 data beside legacy V1 data: migrate the legacy tabs, here on the first read so the
  // first writer builds on them too, and keep the backup's tabs as well
  if (!raw && stored.snoozedTabs) {
    return migrateLegacy(recovered);
  }
  // Fresh install: no key and no backup tab to bring back
  const recoveredCount = Object.keys(recovered.items).length;
  if (raw === undefined && recoveredCount === 0) {
    return { version: CURRENT_SCHEMA_VERSION, items: {}, schedule: {} };
  }

  unsavedRepairs.set(recovered, recoveredCount);

  console.warn('Invalid V2 data, repairing:', validateSnoozedTabsV2(raw).errors);
  try {
    await saveStorageV2(recovered);
  } catch (e) {
    // E.g. quota: still hand back the repaired data, so reads work and a deletion can save
    // a smaller store; the repair is retried on the next read. Nothing committed, so no notice yet.
    console.error('Failed to save repaired storage:', e);
    if (!isPlainObject(raw) || !isPlainObject(raw.items)) unrestorableRepairs.add(recovered);
  }
  return recovered;
}

/**
 * Migrates legacy V1 data to V2, merges it with the backup candidate, and removes it.
 * Neither source is a superset of the other: legacy reappears only if written after the V2
 * migration removed it, and backups hold the tabs snoozed under V2. Keeping both loses neither.
 * Caller must hold storageLock.
 */
async function migrateLegacy(fromBackup: StorageV2): Promise<StorageV2> {
  console.log('Detected legacy data - migrating');
  // Falls back to the legacy key because V2 is absent or empty
  const migrated = await ensureValidStorage();
  // Chosen tie-break: on an ID clash the legacy item wins
  const items = { ...fromBackup.items, ...migrated.items };
  const data: StorageV2 = { version: CURRENT_SCHEMA_VERSION, items, schedule: buildSchedule(items) };
  // A plain upgrade (no backup tab) stays silent; otherwise announce the merged store
  if (Object.keys(fromBackup.items).length > 0) unsavedRepairs.set(data, Object.keys(items).length);
  // Removed only once V2 is saved, so a failed save keeps the legacy tabs for the next read
  await saveStorageV2(data);
  await storage.removeLocal('snoozedTabs');
  return data;
}

/**
 * Saves V2 storage and schedules backup rotation
 */
async function saveStorageV2(v2Data: StorageV2): Promise<void> {
  await storage.setLocal({ snoooze_v2: v2Data });
  const recoveredCount = unsavedRepairs.get(v2Data);
  if (recoveredCount !== undefined) {
    unsavedRepairs.delete(v2Data);
    // Shown by the service worker on boot or on the next popCheck alarm
    await storage.setSession({ pendingRecoveryNotification: recoveredCount });
  }
  // A detached copy: callers may keep mutating v2Data, and the backup must match what was saved
  scheduleBackupRotation(structuredClone(v2Data));
}

/**
 * Delete All: empties the store and removes every other copy of the tabs (backups, legacy
 * data), so no later recovery can bring a cleared tab back.
 */
export async function clearAllSnoozedTabs(): Promise<void> {
  await withStorageLock(async () => {
    backupGeneration++;
    // Empty V2 first: while it is valid no backup is read, so a failed removal below leaves a safe state
    await storage.setLocal({ snoooze_v2: { version: CURRENT_SCHEMA_VERSION, items: {}, schedule: {} } });
    const copies = Object.keys(await storage.getLocal(null))
      .filter(k => k.startsWith(BACKUP_PREFIX) || k === 'snoozedTabs' || k === LEGACY_ARCHIVE_KEY);
    await storage.removeLocal(copies);
  });
  // Clears a size warning the emptied store no longer needs
  await checkStorageSize();
}

// --- Backup & Rotation ---

function scheduleBackupRotation(data: StorageV2): void {
  if (backupTimer) {
    clearTimeout(backupTimer);
  }
  const generation = backupGeneration;
  backupTimer = setTimeout(async () => {
    backupTimer = null;
    // Under the lock, so Delete All cannot run between this check and the backup write
    await withStorageLock(async () => {
      if (generation === backupGeneration) await rotateBackups(data);
    });
    await checkStorageSize();
  }, BACKUP_DEBOUNCE_MS);
}

async function rotateBackups(data: StorageV2): Promise<void> {
  // Use V2 validation
  const validation = validateSnoozedTabsV2(data);

  if (!validation.valid) {
    console.warn('Backup skipped due to invalid V2 data', validation.errors);
    return;
  }

  const dataToBackup = data;

  try {
    // Get all backup keys
    const allStorage = await storage.getLocal(null);
    const backupKeys = Object.keys(allStorage)
      .filter(k => k.startsWith(BACKUP_PREFIX))
      .sort((a, b) => {
        const tsA = parseInt(a.replace(BACKUP_PREFIX, ''), 10);
        const tsB = parseInt(b.replace(BACKUP_PREFIX, ''), 10);
        return tsB - tsA; // Newest first
      });

    // Oldest first, leaving room for the new one: near the quota, writing first would fail
    // and the backups would stop rotating while the store keeps changing
    const keysToDelete = backupKeys.slice(BACKUP_COUNT - 1);
    if (keysToDelete.length > 0) {
      await storage.removeLocal(keysToDelete);
    }
    await storage.setLocal({ [`${BACKUP_PREFIX}${Date.now()}`]: dataToBackup });
  } catch (e) {
    // Backup failed, but don't crash the extension
    console.warn('Backup rotation failed:', e);
  }
}

/**
 * Gets snoozed tabs for the page, repairing the store first if it is invalid.
 * unsaved marks a repair whose tabs cannot be restored or deleted until it is saved.
 */
export async function getSnoozedTabsV2(): Promise<SnoozedTabsResponse> {
  const data = await withStorageLock(getStorageV2);
  return unrestorableRepairs.has(data) ? { ...data, unsaved: true } : data;
}

/**
 * Gets export data (validated V2 format). Includes an unsaved repair, so the user can keep it.
 */
export async function getExportData(): Promise<StorageV2> {
  return withStorageLock(getStorageV2);
}

// An imported file can come from anyone, and every due item opens a tab at once
export const MAX_IMPORT_ITEMS = 1000;

/**
 * Imports tabs from raw data (V1 or V2 format)
 * dryRun runs the same checks and counts without saving, so the confirm shows what would happen.
 * Uses storageLock to prevent race conditions with other storage operations
 */
export async function importTabs(rawData: unknown, { dryRun = false }: { dryRun?: boolean } = {}): Promise<ImportTabsResponse> {
  // Validate input is an object (can be done outside lock)
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return { success: false, error: 'Invalid data structure' };
  }

  // Detect schema version (can be done outside lock)
  const sourceVersion = detectSchemaVersion(rawData);

  if (sourceVersion === null) {
    // Empty or invalid data
    return { success: true, addedCount: 0 };
  }

  // Reject future schema versions (can be done outside lock)
  if (sourceVersion > CURRENT_SCHEMA_VERSION) {
    return {
      success: false,
      error: `Cannot import data from future schema version ${sourceVersion}`
    };
  }

  // Migrate to V2 if needed (can be done outside lock)
  const migrated = sourceVersion === CURRENT_SCHEMA_VERSION
    ? rawData
    : await runMigrations(rawData, sourceVersion, CURRENT_SCHEMA_VERSION);

  // Always sanitize (can be done outside lock): structurally valid data can still hold
  // non-restorable URLs, which would fail and reschedule on every restore attempt
  const importV2Data = sanitizeSnoozedTabsV2(migrated);

  const items = Object.values(importV2Data.items);
  const itemsToImport = items.length;
  if (itemsToImport > MAX_IMPORT_ITEMS) {
    return {
      success: false,
      error: `This file has ${itemsToImport} tabs. You can import up to ${MAX_IMPORT_ITEMS} at a time.`
    };
  }
  const now = Date.now();
  const dueCount = items.filter(item => item.popTime <= now).length;
  if (dryRun || itemsToImport === 0) {
    return { success: true, addedCount: itemsToImport, dueCount };
  }

  // Use storageLock for the read-modify-write cycle
  const task = storageLock.then(async () => {
    // Get existing data (inside lock to ensure consistency)
    const existingData = await getStorageV2();

    // Merged in place: if existingData is an unsaved repair, saving it announces the recovery
    const mergedItems = existingData.items;
    const mergedSchedule = existingData.schedule;
    const addedIds: string[] = [];

    for (const [originalId, item] of Object.entries(importV2Data.items)) {
      let finalId = originalId;

      // Handle ID collision
      if (mergedItems[originalId]) {
        finalId = generateUUID();
      }

      // Add item with potentially new ID
      mergedItems[finalId] = { ...item, id: finalId };

      // Add to schedule
      const popTime = item.popTime;
      if (!mergedSchedule[popTime]) {
        mergedSchedule[popTime] = [];
      }
      mergedSchedule[popTime].push(finalId);
      addedIds.push(finalId);
    }

    await saveChanges(existingData, addedIds);
  });

  storageLock = task.catch(() => { /* ignore */ });

  try {
    await task;
    return { success: true, addedCount: itemsToImport };
  } catch (error) {
    console.error('Import failed:', error);
    return { success: false, error: (error as Error).message };
  }
}

/**
 * Picks the repaired store from a full storage snapshot.
 * Current data wins: tabs snoozed after the corruption are in no backup, and items missing
 * from current data were restored or removed on purpose. A backup copy is used only for an
 * item the current data has but cannot keep. Whole-backup recovery is the fallback for when
 * current data has no usable items map.
 */
function chooseRecoveredData(all: Record<string, unknown>): StorageV2 {
  const backups = Object.keys(all)
    .filter(k => k.startsWith(BACKUP_PREFIX))
    .sort((a, b) => parseInt(b.replace(BACKUP_PREFIX, '')) - parseInt(a.replace(BACKUP_PREFIX, '')))
    .map(k => all[k]);

  const current = all.snoooze_v2;
  const currentItems = isPlainObject(current) ? current.items : undefined;
  if (isPlainObject(currentItems)) {
    const { items } = sanitizeSnoozedTabsV2(current);
    const sanitizedBackups = backups.map(b => sanitizeSnoozedTabsV2(b).items);
    // Own-property checks: an ID like "constructor" must not resolve to Object.prototype
    for (const id of Object.keys(currentItems)) {
      if (Object.hasOwn(items, id)) continue;
      const source = sanitizedBackups.find(b => Object.hasOwn(b, id));
      if (source) items[id] = source[id];
    }
    // Rebuilt from V2 maps, so it is V2 whatever the old tag said
    return { version: CURRENT_SCHEMA_VERSION, items, schedule: buildSchedule(items) };
  }

  // First pass: newest fully valid backup
  for (const backup of backups) {
    if (validateSnoozedTabsV2(backup).valid) {
      // Its maps are valid V2, so it is stored as V2: an old tag would send it to the V1 migrator,
      // and future versions are unsupported (no downgrade path)
      return { ...(backup as StorageV2), version: CURRENT_SCHEMA_VERSION };
    }
  }

  // Second pass: the sanitized backup with the most items (newest wins a tie)
  let best: StorageV2 | null = null;
  for (const backup of backups) {
    const sanitized = sanitizeSnoozedTabsV2(backup);
    if (Object.keys(sanitized.items).length > Object.keys(best?.items ?? {}).length) {
      best = { ...sanitized, version: CURRENT_SCHEMA_VERSION }; // rebuilt V2 maps
    }
  }
  if (best) {
    console.warn('No fully valid backup found. Recovered best available sanitized backup.');
    return best;
  }

  return { version: CURRENT_SCHEMA_VERSION, items: {}, schedule: {} };
}

/**
 * Gets extension settings, merged with defaults
 */
export async function getSettings(): Promise<Settings> {
  return getSettingsWithDefaults();
}

// Queues settings writes so two quick changes cannot both read the old value and drop each other
let settingsLock: Promise<unknown> = Promise.resolve();

/**
 * Merges a validated partial update into the stored settings. Callers send only what changed,
 * so a caller that never loaded the settings cannot wipe the others. A failed read writes nothing.
 */
export function setSettings(patch: Partial<Settings>): Promise<void> {
  const task = settingsLock.then(async () => {
    const { valid, errors } = validateSettingsPatch(patch);
    if (!valid) throw new Error(errors.join('; '));
    const { settings } = await storage.getLocal('settings');
    const base: Partial<Settings> = { ...DEFAULT_SETTINGS, ...(isPlainObject(settings) ? settings : {}) };
    await storage.setLocal({ settings: mergeSettings(base, patch) });
    // Any shortcut write ends the chance to undo a reset
    if (patch.shortcuts) shortcutsUndo = null;
  });
  settingsLock = task.catch(() => undefined);
  return task;
}

type Shortcuts = Record<string, string[]>;

// The one Undo of a shortcuts reset still on offer, kept here so a page cannot send shortcuts of its own.
// Changed only inside settingsLock tasks. A service worker restart loses it, and Undo then refuses safely.
let shortcutsUndo: { token: string; previous: Shortcuts | undefined } | null = null;

/**
 * Reset of the shortcuts: removes the stored `shortcuts` field (absent means the defaults everywhere)
 * and resolves to a token for restoreShortcuts. A reset that removes a field replaces the token, so an older
 * Undo dies. With no field stored it changes nothing and resolves to the token still on offer (or null).
 * Raw read on the settingsLock queue, so a failed read writes nothing and changes nothing.
 */
export function resetShortcuts(): Promise<string | null> {
  const task = settingsLock.then(async () => {
    const { settings } = await storage.getLocal('settings');
    const { shortcuts, ...rest } = isPlainObject(settings) ? settings : {} as Partial<Settings>;
    if (shortcuts === undefined) return shortcutsUndo?.token ?? null;
    await storage.setLocal({ settings: rest });
    shortcutsUndo = { token: crypto.randomUUID(), previous: shortcuts as Shortcuts | undefined };
    return shortcutsUndo.token;
  });
  settingsLock = task.catch(() => undefined);
  return task;
}

/**
 * Undo of resetShortcuts: puts the removed field back exactly, but only for the token still on offer:
 * the one from the latest reset that removed a field, until a shortcut is written or another such
 * reset replaces it, from any Options page. A failed read writes nothing and keeps the token valid.
 */
export function restoreShortcuts(token: string): Promise<void> {
  const task = settingsLock.then(async () => {
    if (shortcutsUndo?.token !== token) throw new Error('Shortcuts changed since the reset');
    const { previous } = shortcutsUndo;
    const { settings } = await storage.getLocal('settings');
    if (previous !== undefined) {
      await storage.setLocal({ settings: { ...(isPlainObject(settings) ? settings : {}), shortcuts: previous } });
    }
    shortcutsUndo = null;
  });
  settingsLock = task.catch(() => undefined);
  return task;
}

// --- Initialization ---

export async function initStorage(): Promise<void> {
  // First, so a failure below cannot skip it
  await storage.removeLocal(LEGACY_ARCHIVE_KEY).catch(e => console.warn('Failed to remove legacy archive:', e));
  // One locked task from the first read to the last write of snoooze_v2,
  // so a snooze arriving during startup cannot be overwritten
  await withStorageLock(async () => {
    // Repairs corrupt data or migrates legacy data first, then persists it with its version field
    const data = await getStorageV2();
    // Still unsaved means getStorageV2's repair write just failed. Retry it once through saveStorageV2,
    // so a transient failure is committed, announced and backed up. A failure that persists (e.g. quota)
    // must not abort startup: every later read keeps the repair in memory and retries it.
    if (unsavedRepairs.has(data)) {
      await saveStorageV2(data).catch(e => console.error('Failed to save repaired storage at startup:', e));
    } else {
      // Drops favicons stored before only displayable ones were kept
      for (const item of Object.values(data.items)) {
        if (item.favicon && !isDisplayableFavicon(item.favicon)) delete item.favicon;
      }
      await storage.setLocal({ snoooze_v2: data });
    }
  });

  // Initialize settings if missing from storage
  const storedSettings = await storage.getLocal('settings');
  if (!storedSettings.settings) {
    await setSettings({ ...DEFAULT_SETTINGS });
  }

  await checkStorageSize();
}


// --- Main Logic (Refactored to V2) ---

let storageLock = Promise.resolve();

function withStorageLock<T>(fn: () => Promise<T>): Promise<T> {
  const task = storageLock.then(fn);
  storageLock = task.then(() => undefined, () => undefined);
  return task;
}

// Removes tabId from the schedule bucket of its stored popTime
function unschedule(v2Data: StorageV2, tabId: string): void {
  const popTime = v2Data.items[tabId].popTime;
  if (v2Data.schedule[popTime]) {
    v2Data.schedule[popTime] = v2Data.schedule[popTime].filter(id => id !== tabId);
    if (v2Data.schedule[popTime].length === 0) {
      delete v2Data.schedule[popTime];
    }
  }
}

// Inner helper: modifies object reference
function removeSnoozedTabV2(tabId: string, v2Data: StorageV2): void {
  if (!Object.hasOwn(v2Data.items, tabId)) return;
  unschedule(v2Data, tabId);
  delete v2Data.items[tabId];
}

// Moves a stored item to popTime. The old bucket comes from the stored item, not from a
// snapshot taken before the lock, which another writer may have changed since.
function moveItem(v2Data: StorageV2, tabId: string, popTime: number): void {
  unschedule(v2Data, tabId);
  v2Data.items[tabId].popTime = popTime;
  (v2Data.schedule[popTime] ??= []).push(tabId);
}

/**
 * Cleanup after a successful restore: a repeating item moves to its next occurrence, any
 * other is removed. Acts only on items still stored and reads their stored copy, so a repeat
 * stopped or an item deleted while it was opening is not brought back. One `now` for the
 * batch keeps a group with one rule in one bucket. If even the patched next times don't fit
 * (a quota error), every restored item is removed instead. Rejects when that write fails too.
 */
async function completeRestore(ids: string[]): Promise<void> {
  const timezone = resolveTimezone((await getSettingsWithDefaults()).timezone);
  const now = Date.now();
  await withStorageLock(async () => {
    const v2Data = await getStorageV2();
    for (const id of ids) {
      if (!Object.hasOwn(v2Data.items, id)) continue;
      const { repeat, popTime } = v2Data.items[id];
      if (repeat) {
        try {
          // max: an early manual restore consumes the occurrence it was waiting for
          moveItem(v2Data, id, nextOccurrence(repeat, Math.max(now, popTime), timezone));
          continue;
        } catch (e) {
          // Removing is the safe fallback: left due, the opened tab would reopen every minute
          console.error('Failed to compute the next occurrence, removing:', id, e);
        }
      }
      removeSnoozedTabV2(id, v2Data);
    }
    try {
      await saveChanges(v2Data, ids, { patchValid: true });
    } catch (e) {
      // Any other failure (e.g. a transient read error) rethrows: the items stay due and are retried
      if (!/quota/i.test((e as Error).message)) throw e;
      // Last resort, storage full even for the patched next times: end the series. Removing only
      // shrinks the store, and a tab that just opened must never reopen every minute.
      console.warn('No room to reschedule restored tabs, removing them instead:', e);
      ids.forEach(id => removeSnoozedTabV2(id, v2Data));
      await saveChanges(v2Data, ids, { patchValid: true });
    }
  });
}

/**
 * Stop repeating: drops the rule and keeps the item's next popTime as a one-shot snooze.
 * Ignores ids not stored. Rejects when the write fails.
 */
export function stopRepeating(ids: string[]): Promise<void> {
  return withStorageLock(async () => {
    const v2Data = await getStorageV2();
    for (const id of ids) {
      if (Object.hasOwn(v2Data.items, id)) delete v2Data.items[id].repeat;
    }
    await saveChanges(v2Data, ids);
  });
}

/**
 * Removes items and saves. Caller must hold storageLock.
 */
async function removeItemsAndSave(pickIds: (v2Data: StorageV2) => string[]): Promise<void> {
  const v2Data = await getStorageV2();
  const ids = pickIds(v2Data);
  ids.forEach(id => removeSnoozedTabV2(id, v2Data));
  await saveChanges(v2Data, ids);
}

/**
 * Saves v2Data, read by getStorageV2, after the items in changedIds were added, changed or removed.
 * Caller must hold storageLock.
 *
 * While a repair is unsaved, the repaired store carries a rebuilt schedule and can exceed the quota
 * even when the change itself is small. Then only the changed items are written into the stored
 * items map as it is. The stored schedule is left alone, so the value stays invalid and the next
 * read repairs it again, rebuilding the schedule from the items: a new or moved item is restored at
 * its popTime. Nothing is announced or backed up, since the repair itself is still not saved.
 * Rejects if the stored items are unusable (whole-backup repair) or even the patch does not fit.
 *
 * patchValid (restore cleanup only): patch a valid stored value too. Moving repeating items to
 * new buckets can grow a valid store past the quota, and a cleanup that never commits reopens
 * the tabs on every alarm. Moved items can grow too (popTime 0 to a 13-digit time), so the patch
 * also drops the stored schedule, an index the repair rebuilds from item popTimes: the next read
 * repairs it like any other invalid value (with the recovery notice once that repair is saved).
 */
async function saveChanges(v2Data: StorageV2, changedIds: string[], { patchValid = false } = {}): Promise<void> {
  try {
    await saveStorageV2(v2Data);
  } catch (e) {
    const raw = (await storage.getLocal('snoooze_v2')).snoooze_v2;
    if (!isPlainObject(raw) || !isPlainObject(raw.items) || (!patchValid && validateSnoozedTabsV2(raw).valid)) throw e;
    for (const id of changedIds) {
      if (Object.hasOwn(v2Data.items, id)) {
        // An own property even for an ID like "__proto__", which plain assignment would turn into a prototype
        Object.defineProperty(raw.items, id, { value: v2Data.items[id], enumerable: true, writable: true, configurable: true });
      } else {
        delete raw.items[id];
      }
    }
    if (patchValid) raw.schedule = {};
    await storage.setLocal({ snoooze_v2: raw });
  }
}

interface TabInput {
  url: string;
  title?: string;
  favIconUrl?: string;
  favicon?: string | null;
  index?: number;
  id?: number | string;
}

async function addSnoozedTab(tab: TabInput, popTime: Date, groupId: string | null, repeat?: Repeat): Promise<void> {
  const task = storageLock.then(async () => {
    const v2Data = await getStorageV2();

    const id = generateUUID();
    const entry: SnoozedItemV2 = {
      id: id,
      url: tab.url,
      title: tab.title,
      // Only favicons the list can show: a data: URI is never shown and can outweigh the item
      favicon: [tab.favIconUrl, tab.favicon].find(isDisplayableFavicon),
      creationTime: new Date().getTime(),
      popTime: popTime.getTime(),
      groupId: groupId,
      index: tab.index,
    };
    // A copy: the stored rule must not share arrays with the caller's
    if (repeat) entry.repeat = { days: [...repeat.days], minute: repeat.minute };

    v2Data.items[id] = entry;

    const timeKey = popTime.getTime();
    if (!v2Data.schedule[timeKey]) {
      v2Data.schedule[timeKey] = [];
    }
    v2Data.schedule[timeKey].push(id);

    await saveChanges(v2Data, [id]);
  });

  storageLock = task.catch(() => { /* ignore */ });
  return task;
}


export async function snooze(tab: TabInput, popTime: number, groupId: string | null = null, repeat?: Repeat): Promise<void> {
  // Reject before saving: the tab is closed below, and recovery would drop an entry with this time
  if (!isValidPopTime(popTime)) {
    throw new Error(`Invalid popTime: ${popTime}`);
  }
  if (repeat !== undefined && !isValidRepeat(repeat)) {
    throw new Error('Invalid repeat');
  }
  const popTimeObj = new Date(popTime);

  if (!isRestorableUrl(tab.url)) {
    console.warn("Skipping invalid/restricted URL:", tab.url);
    return;
  }

  try {
    await addSnoozedTab(tab, popTimeObj, groupId, repeat);
  } catch (e) {
    console.error("Failed to save snoozed tab:", e);
    throw e;
  }

  try {
    // Only close if it's a real tab (number ID), not a re-snoozed item (string ID)
    if (typeof tab.id === 'number') {
      await tabs.remove(tab.id);
    }
  } catch (e) {
    // Tab likely closed
  }

  await countSnoozeForReviewPrompt();
}

// Restore lock: popCheck and the manual group restore open windows one at a time, so a group
// that both pick up is opened once (the second re-reads storage and finds it already removed,
// or moved to its next occurrence).
// popCheck skips instead of queueing while any restore is pending: the 1-min alarm runs it again.
let restoreQueue: Promise<void> = Promise.resolve();
let pendingRestores = 0;

function withRestoreLock<T>(fn: () => Promise<T>): Promise<T> {
  pendingRestores++;
  const task = restoreQueue.then(fn).finally(() => { pendingRestores--; });
  restoreQueue = task.then(() => undefined, () => undefined);
  return task;
}

// Retry configuration
const RETRY_DELAY_MS = 200;
const MAX_RETRIES = 3;
const RESCHEDULE_DELAY_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Delays execution for specified milliseconds
 */
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

interface RetryResult<T> {
  success: boolean;
  result?: T;
  error?: Error;
}

/**
 * Executes an async function with retry logic
 */
async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = MAX_RETRIES,
  delayMs: number = RETRY_DELAY_MS
): Promise<RetryResult<T>> {
  let lastError: Error | undefined;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const result = await fn();
      return { success: true, result };
    } catch (error) {
      lastError = error as Error;
      if (attempt < maxRetries) {
        await delay(delayMs);
      }
    }
  }
  return { success: false, error: lastError };
}

interface PopCheckResult {
  count: number;
}

export async function popCheck(): Promise<PopCheckResult | number> {
  if (pendingRestores > 0 || !navigator.onLine) {
    return 0;
  }

  return withRestoreLock(async () => {
    try {
      // Lock only the read: restoring opens tabs and takes the lock again for its own writes
      const v2Data = await withStorageLock(getStorageV2);
      // As on main, which reads unusable items as empty: restore nothing until the repair is saved
      if (unrestorableRepairs.has(v2Data)) return { count: 0 };
      const now = Date.now();

      const tabsToPop: SnoozedItemV2[] = [];

      for (const timeStr of Object.keys(v2Data.schedule).sort()) {
        const time = parseInt(timeStr);
        if (time < now) {
          const ids = v2Data.schedule[timeStr];
          ids.forEach(id => {
            if (v2Data.items[id]) {
              tabsToPop.push(v2Data.items[id]);
            }
          });
        }
      }

      if (tabsToPop.length > 0) {
        await restoreTabs(tabsToPop);
      }

      return { count: tabsToPop.length };
    } catch (e) {
      // Called fire-and-forget from the alarm/startup handlers: log instead of an unhandled rejection
      console.error('Failed to restore snoozed tabs:', e);
      return 0;
    }
  });
}


async function restoreTabs(tabsToRestore: SnoozedItemV2[]): Promise<void> {
  // A Map, so any stored group ID (even "constructor") is just a key
  const groups = new Map<string, SnoozedItemV2[]>();
  const ungrouped: SnoozedItemV2[] = [];

  tabsToRestore.forEach((tab) => {
    if (tab.groupId) {
      if (!groups.has(tab.groupId)) groups.set(tab.groupId, []);
      groups.get(tab.groupId)!.push(tab);
    } else {
      ungrouped.push(tab);
    }
  });

  const restoredTabs: SnoozedItemV2[] = [];
  const failedTabs: SnoozedItemV2[] = [];

  try {
    // Process groups with retry
    for (const [groupId, groupTabs] of groups) {
      if (groupTabs.length > 0) {
        if (await openGroupWindow(groupTabs)) {
          restoredTabs.push(...groupTabs);
        } else {
          console.warn(`Failed to restore group ${groupId} after ${MAX_RETRIES} retries`);
          failedTabs.push(...groupTabs);
        }
      }
    }

    // Process ungrouped tabs with retry
    if (ungrouped.length > 0) {
      // A focused popup is fine as a target: Chrome redirects tabs.create into a normal window.
      let windowId = await windows.getLastFocused().then((w) => w.id, () => undefined);

      for (const tab of ungrouped) {
        const { success } = await withRetry(async () => {
          if (windowId === undefined) {
            // No window open: the first tab opens the window, so no blank new-tab page is left behind.
            // Seeding per tab keeps one failing URL from failing the rest. incognito: false makes forced-Incognito
            // Chrome reject before opening the URL, instead of opening it and withholding the window.
            const win = await windows.create({ url: tab.url, incognito: false });
            // Like the group path: only a window that holds the tab counts as restored
            if (win?.id === undefined || !win.tabs?.length) {
              if (win?.id !== undefined) await windows.remove(win.id).catch(() => { /* ignore */ });
              throw new Error('Created window has no tab');
            }
            windowId = win.id;
          } else {
            await tabs.create({ windowId, url: tab.url, active: false });
          }
        });

        if (success) {
          restoredTabs.push(tab);
        } else {
          failedTabs.push(tab);
        }
      }
    }
  } finally {
    // Cleanup runs first and unconditionally: if a tab was opened but stays in storage,
    // the next alarm reopens it, so later steps (reschedule, notification) must not block this.
    await completeRestore(restoredTabs.map(tab => tab.id)).catch(err => {
      console.error('Failed to cleanup storage after restore:', err);
    });
  }

  // Handle failed tabs: reschedule to future time and notify user
  if (failedTabs.length > 0) {
    await handleFailedTabs(failedTabs);
  }
}

/**
 * Opens a group's tabs together in a new window, in their saved order, with retry.
 * A window missing any tab is closed, so a failure leaves no half-restored group behind.
 */
async function openGroupWindow(groupTabs: SnoozedItemV2[]): Promise<boolean> {
  const urls = [...groupTabs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((t) => t.url);

  const { success } = await withRetry(async () => {
    let win = await windows.create({ url: urls, focused: true });
    if (win && !win.tabs) {
      try {
        win = await windows.get(win.id!, { populate: true });
      } catch (e) { /* ignore */ }
    }
    if (!win || !win.tabs || win.tabs.length !== urls.length) {
      if (win && win.id) {
        await windows.remove(win.id).catch(() => { /* ignore */ });
      }
      throw new Error(`Partial restore: expected ${urls.length} tabs, got ${win?.tabs?.length || 0}`);
    }
  });
  return success;
}

/**
 * Handles failed tabs by rescheduling them and notifying the user
 */
async function handleFailedTabs(failedTabs: SnoozedItemV2[]): Promise<void> {
  const newPopTime = Date.now() + RESCHEDULE_DELAY_MS;

  // Reschedule failed tabs to future time
  const rescheduled = await withStorageLock(async () => {
    const v2Data = await getStorageV2();
    const done: SnoozedItemV2[] = [];

    for (const tab of failedTabs) {
      // Removed while its restore was failing: scheduling its ID would leave a dangling reference.
      // Own-property check, so an ID like "constructor" never resolves to Object.prototype.
      if (!Object.hasOwn(v2Data.items, tab.id)) continue;

      // Keeps repeat: the retry is this occurrence, and the next one comes from repeat.minute
      moveItem(v2Data, tab.id, newPopTime);
      done.push(tab);
    }

    await saveChanges(v2Data, done.map(tab => tab.id));
    return done;
  }).catch(err => {
    // The tabs stay at their old time, so the next alarm retries them anyway
    console.error('Failed to reschedule failed tabs:', err);
    return failedTabs;
  });

  // Only promise a retry for tabs that are still snoozed
  if (rescheduled.length === 0) return;

  // Store failed tabs info in session storage for Dialog display
  await storage.setSession({
    failedRestoreTabs: rescheduled.map(tab => ({
      id: tab.id,
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon
    }))
  });

  // Show notification to user
  const tabCount = rescheduled.length;
  const tabWord = tabCount === 1 ? 'tab' : 'tabs';
  await notifications.create('restore-failed', {
    type: 'basic',
    iconUrl: runtime.getURL(NOTIFICATION_ICON_URL),
    title: `Failed to restore ${tabCount} ${tabWord}`,
    message: `Click to view details. ${tabWord.charAt(0).toUpperCase() + tabWord.slice(1)} will be retried in 5 minutes.`,
    priority: 2
  });
}


async function createTabsInWindow(tabList: SnoozedItemV2[], w: chrome.windows.Window): Promise<{ success: boolean }[]> {
  const promises = tabList.map((tab) => createTab(tab, w));
  return Promise.all(promises);
}

async function createTab(tab: SnoozedItemV2, w: chrome.windows.Window): Promise<{ success: boolean }> {
  try {
    await tabs.create({
      windowId: w.id,
      url: tab.url,
      active: false,
    });
    return { success: true };
  } catch (e) {
    console.error("Tab creation failed:", tab.url, e);
    return { success: false };
  }
}

// Helpers for manual restore
function getTabsByGroupIdV2(v2Data: StorageV2, groupId: string): SnoozedItemV2[] {
  // Scan items (O(N) but safer than maintaining another index for now)
  return Object.values(v2Data.items).filter(item => item.groupId === groupId);
}

/**
 * Manual Restore of a window group, bound to the occurrence the page showed: popTime is the
 * earliest popTime of the group's stored members. If none is stored or that changed (an alarm
 * restore ran first and moved or removed them), nothing opens.
 * Rejects when the group was not opened, so the page can tell the user.
 */
export async function restoreWindowGroup(groupId: string, popTime: number): Promise<void> {
  // Shares popCheck's lock: an alarm restoring the same group at the same time would open it twice
  return withRestoreLock(async () => {
    const v2Data = await withStorageLock(getStorageV2);
    // Same guard as popCheck: removing the group could not commit, so it would reopen on every click
    if (unrestorableRepairs.has(v2Data)) {
      throw new Error('Recovered tabs cannot be restored until they are saved');
    }

    const groupTabs = getTabsByGroupIdV2(v2Data, groupId);
    // Already restored (e.g. by the alarm) or deleted: nothing left to open
    if (groupTabs.length === 0 || Math.min(...groupTabs.map(t => t.popTime)) !== popTime) return;

    if (!(await openGroupWindow(groupTabs))) {
      // The group stays snoozed, so the user can try again
      throw new Error(`Failed to restore group ${groupId} after ${MAX_RETRIES} retries`);
    }
    await completeRestore(groupTabs.map(t => t.id));
  });
}


// Both reject when the write fails, so the page does not report a delete that never happened
export function removeSnoozedTabWrapper(tab: SnoozedItemV2): Promise<void> {
  return withStorageLock(() => removeItemsAndSave(() => [tab.id]));
}

export function removeWindowGroup(groupId: string): Promise<void> {
  return withStorageLock(() =>
    removeItemsAndSave(v2Data => Object.keys(v2Data.items).filter(id => v2Data.items[id].groupId === groupId))
  );
}

/**
 * Puts deleted items back unchanged (Undo delete): same id, popTime, group and index.
 * Like the removers it rejects on failure, so the page can tell the user the Undo failed.
 * Skips ids already stored (a repeated Undo) and invalid entries, and normalizes the rest
 * (the payload comes from a page).
 * A popTime that passed meanwhile is kept: the next popCheck restores the item as it would have.
 */
export async function reinsertSnoozedItems(items: SnoozedItemV2[]): Promise<void> {
  return withStorageLock(async () => {
    const v2Data = await getStorageV2();
    const inserted: string[] = [];
    for (const raw of items) {
      const item = normalizeItem(raw);
      if (!item) continue;
      if (Object.hasOwn(v2Data.items, item.id)) continue;
      v2Data.items[item.id] = item;
      (v2Data.schedule[item.popTime] ??= []).push(item.id);
      inserted.push(item.id);
    }
    await saveChanges(v2Data, inserted);
  });
}
