import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { removeSnoozedTabWrapper, removeWindowGroup, popCheck, initStorage, restoreWindowGroup, snooze, reinsertSnoozedItems, importTabs, getSnoozedTabsV2, getExportData } from './snoozeLogic';
import type { SnoozedItemV2 } from '../types';
import { DEFAULT_SETTINGS } from '../utils/constants';

// Storage near quota. The mock counts bytes as key length + JSON length and rejects a set
// over the limit, so a repair that rebuilds a missing schedule can fail to save.
const NOW = 1625097600000;
const N = 50;
const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const item = (i: number, popTime: number): SnoozedItemV2 => ({
  id: uuid(i), url: `https://example.com/page/${i}`, title: `Example page ${i}`,
  favicon: 'https://example.com/favicon.ico', creationTime: NOW - 3600000, popTime, index: i,
});
const bytes = (s: Record<string, unknown>) =>
  Object.entries(s).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);

let store: Record<string, unknown> = {};
let limit = Infinity;
let sessionSets: unknown[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  store = {};
  limit = Infinity;
  sessionSets = [];
  vi.stubGlobal('navigator', { onLine: true });
  globalThis.chrome = {
    windows: { getLastFocused: vi.fn().mockResolvedValue({ id: 1 }), create: vi.fn() },
    tabs: { create: vi.fn().mockResolvedValue({}), remove: vi.fn().mockResolvedValue(undefined) },
    storage: {
      local: {
        get: vi.fn((key: string | string[] | null) => {
          const snap = structuredClone(store);
          if (key === null) return Promise.resolve(snap);
          const keys = ([] as string[]).concat(key);
          return Promise.resolve(Object.fromEntries(keys.filter(k => k in snap).map(k => [k, snap[k]])));
        }),
        set: vi.fn((obj: Record<string, unknown>) => {
          const next = { ...store, ...structuredClone(obj) };
          if (bytes(next) > limit) return Promise.reject(new Error('QUOTA_BYTES quota exceeded'));
          store = next;
          return Promise.resolve();
        }),
        remove: vi.fn((keys: string | string[]) => {
          for (const k of ([] as string[]).concat(keys)) delete store[k];
          return Promise.resolve();
        }),
        getBytesInUse: vi.fn(() => Promise.resolve(bytes(store))),
      },
      session: {
        set: vi.fn((o: unknown) => { sessionSets.push(o); return Promise.resolve(); }),
        get: vi.fn().mockResolvedValue({}),
      },
    },
    action: { setBadgeText: vi.fn(), setBadgeBackgroundColor: vi.fn() },
    notifications: { create: vi.fn() },
    runtime: { getURL: vi.fn((path: string) => `chrome-extension://fake-id/${path}`) },
  } as unknown as typeof chrome;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const storedItemCount = () => Object.keys((store.snoooze_v2 as { items: object }).items).length;

// N future items in no schedule bucket plus one listed item, with too little room for the
// rebuilt schedule. Valid on main, so main's removals simply shrink the stored value.
function unlistedItemsNearQuota(listedPopTime: number) {
  const items: Record<string, SnoozedItemV2> = {};
  for (let i = 1; i <= N; i++) items[uuid(i)] = item(i, NOW + i * 3600000);
  items[uuid(0)] = item(0, listedPopTime);
  store = { snoooze_v2: { version: 2, items, schedule: { [listedPopTime]: [uuid(0)] } } };
  limit = bytes(store) + 200;
}

describe('repair that does not fit in storage', () => {
  it('a deletion still shrinks the stored value', async () => {
    unlistedItemsNearQuota(NOW + 999999);

    await removeSnoozedTabWrapper(item(1, NOW + 3600000));

    expect(storedItemCount()).toBe(N);
  });

  it('a restored tab is removed and opens only once over three alarms', async () => {
    unlistedItemsNearQuota(NOW - 1000);

    for (let n = 0; n < 3; n++) {
      const p = popCheck();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }

    expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(store.snoooze_v2).toBeDefined();
    expect(Object.hasOwn((store.snoooze_v2 as { items: object }).items, uuid(0))).toBe(false);
  });

  it('a repeat cleanup that grows a valid store past the quota still moves the tabs, so each opens once', async () => {
    // A daily and a weekly (Friday) tab share one due bucket. After the restore they move to
    // two buckets (today 9:00 and Friday 9:00 UTC), which no longer fits.
    const items: Record<string, SnoozedItemV2> = {};
    // Off the hour, so no filler shares a bucket with the next occurrences
    for (let i = 1; i <= N; i++) items[uuid(i)] = item(i, NOW + i * 3600000 + 1000);
    const due = NOW - 1000;
    items[uuid(100)] = { ...item(100, due), repeat: { days: [0, 1, 2, 3, 4, 5, 6], minute: 540 } };
    items[uuid(101)] = { ...item(101, due), repeat: { days: [5], minute: 540 } };
    const schedule: Record<string, string[]> = {};
    for (const id of Object.keys(items)) (schedule[String(items[id].popTime)] ??= []).push(id);
    store = { settings: { timezone: 'UTC' }, snoooze_v2: { version: 2, items, schedule } };
    limit = bytes(store) + 5;

    for (let n = 0; n < 2; n++) {
      const p = popCheck();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }

    expect(chrome.tabs.create).toHaveBeenCalledTimes(2);
    const stored = (store.snoooze_v2 as { items: Record<string, SnoozedItemV2> }).items;
    expect(stored[uuid(100)].popTime).toBe(Date.UTC(2021, 6, 1, 9, 0));
    expect(stored[uuid(101)].popTime).toBe(Date.UTC(2021, 6, 2, 9, 0));
    // Reads rebuild the schedule from the items, so the page and the alarm see the new times
    const data = await getSnoozedTabsV2();
    expect(data.schedule[Date.UTC(2021, 6, 1, 9, 0)]).toEqual([uuid(100)]);
    expect(data.schedule[Date.UTC(2021, 6, 2, 9, 0)]).toEqual([uuid(101)]);
    expect(storedItemCount()).toBe(N + 2);
  });

  it('a repeat cleanup whose items themselves grow (popTime 0 to a timestamp) still commits, so each opens once', async () => {
    // An imported daily and weekly (Friday) tab share a valid "0" bucket; moving them to
    // 13-digit popTimes makes the items longer, so only dropping the schedule leaves room
    const items: Record<string, SnoozedItemV2> = {};
    for (let i = 1; i <= N; i++) items[uuid(i)] = item(i, NOW + i * 3600000 + 1000);
    items[uuid(100)] = { ...item(100, 0), repeat: { days: [0, 1, 2, 3, 4, 5, 6], minute: 540 } };
    items[uuid(101)] = { ...item(101, 0), url: 'https://example.com/weekly', repeat: { days: [5], minute: 540 } };
    const schedule: Record<string, string[]> = {};
    for (const id of Object.keys(items)) (schedule[String(items[id].popTime)] ??= []).push(id);
    store = { settings: { timezone: 'UTC' }, snoooze_v2: { version: 2, items, schedule } };
    limit = bytes(store) + 5;

    for (let n = 0; n < 2; n++) {
      const p = popCheck();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }

    const opened = (chrome.tabs.create as ReturnType<typeof vi.fn>).mock.calls.map(([o]) => (o as { url: string }).url);
    expect(opened.sort()).toEqual([items[uuid(100)].url, 'https://example.com/weekly'].sort());
    const stored = (store.snoooze_v2 as { items: Record<string, SnoozedItemV2> }).items;
    expect(stored[uuid(100)].popTime).toBe(Date.UTC(2021, 6, 1, 9, 0));
    expect(stored[uuid(101)].popTime).toBe(Date.UTC(2021, 6, 2, 9, 0));
    const data = await getSnoozedTabsV2();
    expect(data.schedule[Date.UTC(2021, 6, 1, 9, 0)]).toEqual([uuid(100)]);
    expect(data.schedule[Date.UTC(2021, 6, 2, 9, 0)]).toEqual([uuid(101)]);
    expect(Object.keys(data.items)).toHaveLength(N + 2);
  });

  it('when even the patched next times do not fit, the opened repeating tabs are removed instead of reopening', async () => {
    // Short ids sharing popTime 0: dropping the schedule frees less than the two longer popTimes cost
    const a = { ...item(1, 0), id: 'a', url: 'https://example.com/daily', repeat: { days: [0, 1, 2, 3, 4, 5, 6], minute: 540 } };
    const b = { ...item(2, 0), id: 'b', url: 'https://example.com/weekly', repeat: { days: [5], minute: 540 } };
    store = {
      settings: { timezone: 'UTC' },
      snoooze_v2: { version: 2, items: { a, b }, schedule: { 0: ['a', 'b'] } },
      filler: 'x'.repeat(1000),
    };
    limit = bytes(store) + 5;

    for (let n = 0; n < 3; n++) {
      const p = popCheck();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }

    const opened = (chrome.tabs.create as ReturnType<typeof vi.fn>).mock.calls.map(([o]) => (o as { url: string }).url);
    expect(opened.sort()).toEqual(['https://example.com/daily', 'https://example.com/weekly']);
    expect(storedItemCount()).toBe(0);
  });

  it('a failure that is not about the quota keeps the series, and the next alarm completes it', async () => {
    const a = { ...item(1, 0), id: 'a', url: 'https://example.com/daily', repeat: { days: [0, 1, 2, 3, 4, 5, 6], minute: 540 } };
    const b = { ...item(2, 0), id: 'b', url: 'https://example.com/weekly', repeat: { days: [5], minute: 540 } };
    store = {
      settings: { timezone: 'UTC' },
      snoooze_v2: { version: 2, items: { a, b }, schedule: { 0: ['a', 'b'] } },
      filler: 'x'.repeat(1000),
    };
    limit = bytes(store) + 5;
    // The full save hits the quota, then the fallback's own read fails for another reason
    const get = chrome.storage.local.get as ReturnType<typeof vi.fn>;
    const realGet = get.getMockImplementation() as (key: string | string[] | null) => Promise<Record<string, unknown>>;
    let failReads = 1;
    get.mockImplementation((key: string | string[] | null) => {
      if (key === 'snoooze_v2' && failReads-- > 0) return Promise.reject(new Error('IO error'));
      return realGet(key);
    });

    const first = popCheck();
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    const items = () => (store.snoooze_v2 as { items: Record<string, SnoozedItemV2> }).items;
    expect(items().a.repeat).toBeDefined();
    expect(items().b.repeat).toBeDefined();

    // Storage recovers: the still-due tabs are retried (as before this change) and rescheduled
    limit = Infinity;
    const second = popCheck();
    await vi.advanceTimersByTimeAsync(1000);
    await second;
    expect(items().a.popTime).toBe(Date.UTC(2021, 6, 1, 9, 0));
    expect(items().b.popTime).toBe(Date.UTC(2021, 6, 2, 9, 0));
  });

  it('an unsaved whole-backup recovery does not reopen tabs on every alarm', async () => {
    // Stored items are unusable, so restore cleanup cannot shrink the stored value
    const items: Record<string, SnoozedItemV2> = {};
    for (let i = 1; i <= N; i++) items[uuid(i)] = item(i, NOW + i * 3600000);
    items[uuid(0)] = item(0, NOW - 1000);
    const schedule: Record<string, string[]> = {};
    for (const id of Object.keys(items)) (schedule[String(items[id].popTime)] ??= []).push(id);
    store = {
      snoooze_v2: { version: 2, items: 'broken', schedule: {} },
      snoozedTabs_backup_1625000000000: { version: 2, items, schedule },
    };
    limit = bytes(store) + 50;

    for (let n = 0; n < 3; n++) {
      const p = popCheck();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }

    // As on main, nothing is restored from data that cannot be saved
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });

  // Stored items unusable, so only the whole backup (tabs 1-2 in group g1) holds the tabs, with
  // room for neither it nor a rebuilt store
  function unsavedWholeBackupRecovery() {
    const items: Record<string, SnoozedItemV2> = {};
    for (let i = 1; i <= N; i++) items[uuid(i)] = { ...item(i, NOW + i * 3600000), ...(i <= 2 ? { groupId: 'g1' } : {}) };
    const schedule: Record<string, string[]> = {};
    for (const id of Object.keys(items)) (schedule[String(items[id].popTime)] ??= []).push(id);
    store = {
      snoooze_v2: { version: 2, items: 'broken', schedule: {} },
      snoozedTabs_backup_1625000000000: { version: 2, items, schedule },
    };
    limit = bytes(store) + 50;
    return items;
  }

  it('manual group restore opens nothing from an unsaved whole-backup recovery and says so', async () => {
    unsavedWholeBackupRecovery();
    (chrome.windows.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 2, tabs: [{}, {}] });

    await expect(restoreWindowGroup('g1', NOW + 3600000)).rejects.toThrow();
    await expect(restoreWindowGroup('g1', NOW + 3600000)).rejects.toThrow();

    // As on main, which reads unusable items as empty
    expect(chrome.windows.create).not.toHaveBeenCalled();
  });

  it('the list read tells the page the recovered tabs are not saved', async () => {
    const items = unsavedWholeBackupRecovery();

    const data = await getSnoozedTabsV2();

    expect(Object.keys(data.items)).toHaveLength(N);
    expect(data.unsaved).toBe(true);
    // Export carries the recovered tabs, not the page-only flag
    const exported = await getExportData();
    expect(exported).toEqual({ version: 2, items, schedule: expect.any(Object) });
  });

  it('the list read does not flag a repair whose changes still save', async () => {
    unlistedItemsNearQuota(NOW + 999999);

    const data = await getSnoozedTabsV2();

    expect(Object.keys(data.items)).toHaveLength(N + 1);
    expect(data.unsaved).toBeUndefined();
  });

  it('deletes from an unsaved whole-backup recovery reject', async () => {
    unsavedWholeBackupRecovery();

    await expect(removeSnoozedTabWrapper(item(3, NOW + 3 * 3600000))).rejects.toThrow('quota');
    await expect(removeWindowGroup('g1')).rejects.toThrow('quota');
  });

  it('an import that first saves a repair announces the recovery', async () => {
    unsavedWholeBackupRecovery();
    // A transient failure: only the repair write is rejected, the import's write fits
    limit = Infinity;
    const set = chrome.storage.local.set as ReturnType<typeof vi.fn>;
    const realSet = set.getMockImplementation()!;
    set.mockImplementationOnce(() => Promise.reject(new Error('transient write failure')));
    set.mockImplementation(realSet);
    const fresh = item(100, NOW + 7200000);

    const result = await importTabs({ version: 2, items: { [fresh.id]: fresh }, schedule: { [fresh.popTime]: [fresh.id] } });

    expect(result).toEqual({ success: true, addedCount: 1 });
    expect(storedItemCount()).toBe(N + 1);
    expect(sessionSets).toContainEqual({ pendingRecoveryNotification: N });
  });

  it('the recovery notice counts the tabs recovered, even if cleanup then removes them', async () => {
    // The only tab is overdue and in no bucket; only the store without it fits
    const only = item(1, NOW - 1000);
    store = { snoooze_v2: { version: 2, items: { [only.id]: only }, schedule: {} } };
    limit = bytes(store) + 5;

    const p = popCheck();
    await vi.advanceTimersByTimeAsync(1000);
    await p;

    expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(sessionSets).toContainEqual({ pendingRecoveryNotification: 1 });
  });

  it('the first later write that saves a repaired store announces the recovery', async () => {
    // Invalid on main too (a dangling ID); a backup holds the same items
    const due = NOW - 1000;
    const items: Record<string, SnoozedItemV2> = {};
    for (let i = 1; i <= N; i++) items[uuid(i)] = item(i, NOW + i * 3600000);
    items[uuid(0)] = item(0, due);
    const current = { version: 2, items, schedule: { [due]: [uuid(0)], [NOW + 5]: ['gone'] } };
    store = {
      snoooze_v2: current,
      snoozedTabs_backup_1625000000000: { version: 2, items, schedule: { [due]: [uuid(0)] } },
      settings: { 'start-day': '8:00 AM' },
    };
    limit = bytes(store) - bytes({ snoooze_v2: current }) + 15700;

    await initStorage();
    for (let n = 0; n < 2; n++) {
      const p = popCheck();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }

    expect(storedItemCount()).toBe(N);
    expect(sessionSets).toContainEqual({ pendingRecoveryNotification: expect.any(Number) });
  });
  // Room for one more item (~300 bytes) but not for the rebuilt schedule (~2.9KB)
  const roomForOneItem = () => { limit = bytes(store) + 600; };

  async function runPopCheck() {
    const p = popCheck();
    await vi.advanceTimersByTimeAsync(1000);
    await p;
  }

  it('a new snooze is saved, closes its tab and is restored when due', async () => {
    unlistedItemsNearQuota(NOW + 999999);
    roomForOneItem();

    await snooze({ url: 'https://example.com/new', title: 'New', id: 7 }, NOW + 60000);

    expect(chrome.tabs.remove).toHaveBeenCalledWith(7);
    expect(storedItemCount()).toBe(N + 2);
    // The repair is still unsaved: no recovery notice and no backup of the patched value
    await vi.advanceTimersByTimeAsync(3000);
    expect(sessionSets).not.toContainEqual({ pendingRecoveryNotification: expect.anything() });
    expect(Object.keys(store).some(k => k.startsWith('snoozedTabs_backup_'))).toBe(false);

    vi.setSystemTime(NOW + 120000);
    await runPopCheck();
    expect(chrome.tabs.create).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://example.com/new' }));
  });

  it('a failed restore is rescheduled five minutes later instead of reopening every alarm', async () => {
    unlistedItemsNearQuota(NOW - 1000);
    (chrome.tabs.create as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('cannot open'));

    await runPopCheck();
    const attempts = (chrome.tabs.create as ReturnType<typeof vi.fn>).mock.calls.length;
    await runPopCheck();

    const stored = (store.snoooze_v2 as { items: Record<string, SnoozedItemV2> }).items;
    // Five minutes after the failed attempts (the retries take a few hundred ms)
    expect(stored[uuid(0)].popTime).toBeGreaterThanOrEqual(NOW + 5 * 60 * 1000);
    expect(chrome.notifications.create).toHaveBeenCalledWith('restore-failed', expect.anything());
    expect(chrome.tabs.create).toHaveBeenCalledTimes(attempts);
  });

  it('Undo puts a deleted item back', async () => {
    unlistedItemsNearQuota(NOW + 999999);
    const deleted = item(1, NOW + 3600000);

    await removeSnoozedTabWrapper(deleted);
    await reinsertSnoozedItems([deleted]);

    expect(storedItemCount()).toBe(N + 1);
  });

  it('an import is saved, including an item whose ID is already stored', async () => {
    unlistedItemsNearQuota(NOW + 999999);
    limit = bytes(store) + 1000;
    const fresh = item(100, NOW + 7200000);
    const clash = { ...item(1, NOW + 9000000), title: 'Imported copy' };

    const result = await importTabs({
      version: 2,
      items: { [fresh.id]: fresh, [clash.id]: clash },
      schedule: { [fresh.popTime]: [fresh.id], [clash.popTime]: [clash.id] },
    });

    expect(result).toEqual({ success: true, addedCount: 2 });
    const stored = (store.snoooze_v2 as { items: Record<string, SnoozedItemV2> }).items;
    expect(Object.keys(stored)).toHaveLength(N + 3);
    expect(stored[fresh.id]).toBeDefined();
    expect(stored[uuid(1)].title).toBe('Example page 1');
    expect(Object.values(stored).filter(i => i.title === 'Imported copy')).toHaveLength(1);
  });

  it('a snooze still fails at a genuine quota and leaves the tab open', async () => {
    const only = item(1, NOW + 3600000);
    store = { snoooze_v2: { version: 2, items: { [only.id]: only }, schedule: { [only.popTime]: [only.id] } } };
    limit = bytes(store);

    await expect(snooze({ url: 'https://example.com/new', id: 7 }, NOW + 60000)).rejects.toThrow('quota');

    expect(chrome.tabs.remove).not.toHaveBeenCalled();
    expect(storedItemCount()).toBe(1);
  });

  it('a snooze is not written onto unusable stored items', async () => {
    const items: Record<string, SnoozedItemV2> = {};
    for (let i = 1; i <= N; i++) items[uuid(i)] = item(i, NOW + i * 3600000);
    const schedule: Record<string, string[]> = {};
    for (const id of Object.keys(items)) (schedule[String(items[id].popTime)] ??= []).push(id);
    store = {
      snoooze_v2: { version: 2, items: 'broken', schedule: {} },
      snoozedTabs_backup_1625000000000: { version: 2, items, schedule },
    };
    limit = bytes(store) + 600;

    await expect(snooze({ url: 'https://example.com/new', id: 7 }, NOW + 60000)).rejects.toThrow('quota');

    expect(chrome.tabs.remove).not.toHaveBeenCalled();
    expect((store.snoooze_v2 as { items: unknown }).items).toBe('broken');
  });

  it('startup completes when the repair does not fit', async () => {
    unlistedItemsNearQuota(NOW + 999999);
    // The default settings fit, the rebuilt schedule does not
    limit = bytes(store) + bytes({ settings: DEFAULT_SETTINGS }) + 100;

    await expect(initStorage()).resolves.toBeUndefined();

    expect(store.settings).toEqual(DEFAULT_SETTINGS);
  });
});

describe('storage footprint', () => {
  const v2 = (items: SnoozedItemV2[]) => ({
    version: 2,
    items: Object.fromEntries(items.map(i => [i.id, i])),
    schedule: Object.fromEntries(items.map(i => [String(i.popTime), [i.id]])),
  });
  const backupKeys = () => Object.keys(store).filter(k => k.startsWith('snoozedTabs_backup_')).sort();
  const stored = () => (store.snoooze_v2 as { items: Record<string, SnoozedItemV2> }).items;

  it('a backup still rotates when only the three backups fit, by removing the oldest first', async () => {
    const old = v2([item(1, NOW + 3600000)]);
    store = {
      snoooze_v2: old,
      snoozedTabs_backup_1625000000001: old,
      snoozedTabs_backup_1625000000002: old,
      snoozedTabs_backup_1625000000003: old,
    };
    // Room for the new item in the store and in one backup, not for a fourth backup
    limit = bytes(store) + 2 * JSON.stringify(item(2, NOW + 60000)).length + 100;

    await snooze({ url: 'https://example.com/new', id: 7 }, NOW + 60000);
    await vi.advanceTimersByTimeAsync(3000);

    const keys = backupKeys();
    expect(keys).toHaveLength(3);
    expect(keys).not.toContain('snoozedTabs_backup_1625000000001');
    const newest = store[keys[2]] as { items: Record<string, SnoozedItemV2> };
    expect(Object.values(newest.items).map(i => i.url)).toContain('https://example.com/new');
  });

  it('two writes within the debounce add one backup holding both, and keep the two newest old ones', async () => {
    const old = v2([item(1, NOW + 3600000)]);
    store = {
      snoooze_v2: old,
      snoozedTabs_backup_1625000000001: old,
      snoozedTabs_backup_1625000000002: old,
      snoozedTabs_backup_1625000000003: old,
    };

    await snooze({ url: 'https://example.com/a', id: 7 }, NOW + 60000);
    await vi.advanceTimersByTimeAsync(1000);
    await snooze({ url: 'https://example.com/b', id: 8 }, NOW + 60000);
    // Nothing rotates until the full debounce has passed since the last write
    await vi.advanceTimersByTimeAsync(1999);
    expect(backupKeys()).toEqual([
      'snoozedTabs_backup_1625000000001', 'snoozedTabs_backup_1625000000002', 'snoozedTabs_backup_1625000000003',
    ]);
    await vi.advanceTimersByTimeAsync(1);

    const keys = backupKeys();
    expect(keys.slice(0, 2)).toEqual(['snoozedTabs_backup_1625000000002', 'snoozedTabs_backup_1625000000003']);
    expect(keys).toHaveLength(3);
    const newest = store[keys[2]] as { items: Record<string, SnoozedItemV2> };
    expect(Object.values(newest.items).map(i => i.url)).toEqual(expect.arrayContaining(['https://example.com/a', 'https://example.com/b']));
  });

  it('a snooze keeps an https favicon and drops a data: one, which the list never shows', async () => {
    await snooze({ url: 'https://example.com/a', id: 1, favIconUrl: 'https://example.com/a.ico' }, NOW + 60000);
    await snooze({ url: 'https://example.com/b', id: 2, favIconUrl: `data:image/png;base64,${'A'.repeat(5000)}` }, NOW + 60000);

    const byUrl = Object.fromEntries(Object.values(stored()).map(i => [i.url, i]));
    expect(byUrl['https://example.com/a'].favicon).toBe('https://example.com/a.ico');
    expect(byUrl['https://example.com/b'].favicon).toBeUndefined();
  });

  it('startup drops data: favicons already stored', async () => {
    const inline = { ...item(1, NOW + 3600000), favicon: 'data:image/png;base64,AAAA' };
    const kept = item(2, NOW + 7200000);
    store = { snoooze_v2: v2([inline, kept]) };

    await initStorage();

    expect(stored()[inline.id].favicon).toBeUndefined();
    expect(stored()[kept.id].favicon).toBe('https://example.com/favicon.ico');
  });
});
