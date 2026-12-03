import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { removeSnoozedTabWrapper, removeWindowGroup, reinsertSnoozedItems, restoreWindowGroup, snooze, popCheck, initStorage, recoverFromBackup, importTabs, clearAllSnoozedTabs, getSnoozedTabsV2 } from './snoozeLogic';
import type { SnoozedItemV2 } from '../types';
import { validateSnoozedTabsV2 } from '../utils/validation';

// Type for V2 storage data in tests (version is optional for flexibility)
interface TestStorageV2 {
  version?: number;
  items: Record<string, SnoozedItemV2>;
  schedule: Record<string, string[]>;
}

// Helpers
const MOCK_TIME = 1625097600000;
const TAB_URL = 'https://example.com';

const createV2Data = (items: Record<string, SnoozedItemV2> = {}, schedule: Record<string, string[]> = {}): { snoooze_v2: TestStorageV2 } => ({
  snoooze_v2: {
    items,
    schedule
  }
});

const createItem = (id: string, popTime: number, overrides: Partial<SnoozedItemV2> = {}): SnoozedItemV2 => ({
  id,
  url: TAB_URL,
  creationTime: MOCK_TIME - 3600000,
  popTime,
  ...overrides
});

describe('snoozeLogic Safety Checks (V2)', () => {
  let mockStorage: Record<string, unknown> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(MOCK_TIME);
    mockStorage = {};

    globalThis.chrome = {
      windows: {
        getLastFocused: vi.fn(),
        create: vi.fn(),
        get: vi.fn(),
        remove: vi.fn().mockResolvedValue(undefined),
      },
      tabs: {
        create: vi.fn().mockResolvedValue({}),
        remove: vi.fn().mockResolvedValue(undefined),
      },
      runtime: {
        getURL: vi.fn((path: string) => `chrome-extension://fake-id/${path}`),
      },
      storage: {
        local: {
          get: vi.fn((key: string | string[] | null) => {
             // A copy, like chrome.storage: later writes must not change a snapshot already read
             if (key === null) return Promise.resolve({ ...mockStorage });
             if (typeof key === 'string') return Promise.resolve({ [key]: mockStorage[key] });
             return Promise.resolve(mockStorage);
          }),
          set: vi.fn((obj: Record<string, unknown>) => {
            Object.assign(mockStorage, obj);
            return Promise.resolve();
          }),
          remove: vi.fn((keys: string | string[]) => {
            for (const k of ([] as string[]).concat(keys)) delete mockStorage[k];
            return Promise.resolve();
          })
        },
        session: { set: vi.fn() }
      },
      action: {
        setBadgeText: vi.fn(),
        setBadgeBackgroundColor: vi.fn(),
      },
      notifications: { create: vi.fn() }
    } as unknown as typeof chrome;
  });

  afterEach(() => {
      vi.useRealTimers();
  });

  it('initStorage triggers recovery and sets notification when V2 data is invalid', async () => {
    mockStorage = {
      snoooze_v2: { items: 'oops', schedule: {} }
    };
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);

    await initStorage();

    expect(chrome.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        snoooze_v2: expect.objectContaining({
          items: expect.any(Object),
          schedule: expect.any(Object),
        })
      })
    );
    expect(chrome.storage.session.set).toHaveBeenCalledWith(
      expect.objectContaining({ pendingRecoveryNotification: expect.any(Number) })
    );
  });

  it('initStorage keeps tabs snoozed after corruption', async () => {
    const t1 = createItem('t1', MOCK_TIME + 1000);
    const t2 = createItem('t2', MOCK_TIME + 2000);
    mockStorage = {
      snoozedTabs_backup_100: createV2Data({ t1 }, { [t1.popTime]: ['t1'] }).snoooze_v2,
      // t2 was snoozed after a deleted ID was left in the schedule, so no backup has it
      snoooze_v2: { version: 2, items: { t1, t2 }, schedule: { [t1.popTime]: ['t1', 'deleted'], [t2.popTime]: ['t2'] } },
      settings: {},
    };

    await initStorage();

    const stored = mockStorage.snoooze_v2 as TestStorageV2;
    expect(Object.keys(stored.items).sort()).toEqual(['t1', 't2']);
    expect(stored.schedule).toEqual({ [t1.popTime]: ['t1'], [t2.popTime]: ['t2'] });
  });

  describe('recovery prefers current data', () => {
    const backupKey = 'snoozedTabs_backup_100';

    it('recoverFromBackup keeps current items and rebuilds schedule', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      const old = createItem('old', MOCK_TIME + 5000);
      mockStorage = {
        [backupKey]: createV2Data({ old }, { [old.popTime]: ['old'] }).snoooze_v2,
        snoooze_v2: { items: { t1 }, schedule: { [t1.popTime]: 'not-array' } },
      };

      const result = await recoverFromBackup();

      const stored = mockStorage.snoooze_v2 as TestStorageV2;
      expect(stored).toEqual({ version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } });
      expect(result).toEqual({ recovered: true, tabCount: 1, sanitized: true });
    });

    it('recoverFromBackup borrows only unschedulable items from backup', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      const t2 = createItem('t2', MOCK_TIME + 2000);
      const t3 = createItem('t3', MOCK_TIME + 3000);
      mockStorage = {
        [backupKey]: createV2Data({ t2, t3 }, { [t2.popTime]: ['t2'], [t3.popTime]: ['t3'] }).snoooze_v2,
        snoooze_v2: { items: { t1, t2: { ...t2, popTime: NaN } }, schedule: { [t1.popTime]: ['t1'], NaN: ['t2'] } },
      };

      await recoverFromBackup();

      const stored = mockStorage.snoooze_v2 as TestStorageV2;
      expect(stored.items).toEqual({ t1, t2 });
      expect(stored.schedule).toEqual({ [t1.popTime]: ['t1'], [t2.popTime]: ['t2'] });
    });

    it('initStorage repairs an item listed only under a "NaN" bucket', async () => {
      const due = createItem('due', MOCK_TIME - 1000);
      const future = createItem('future', MOCK_TIME + 60000);
      mockStorage = {
        snoooze_v2: { version: 2, items: { due, future }, schedule: { NaN: ['due'], [future.popTime]: ['future'] } },
        settings: {},
      };

      await initStorage();

      const stored = mockStorage.snoooze_v2 as TestStorageV2;
      expect(stored.schedule).toEqual({ [due.popTime]: ['due'], [future.popTime]: ['future'] });
      expect(chrome.storage.session.set).toHaveBeenCalledWith({ pendingRecoveryNotification: 2 });

      // The repaired item is now due and opens once; the future one stays scheduled
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
      const popPromise = popCheck();
      await vi.runAllTimersAsync();
      await popPromise;
      expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.create).toHaveBeenCalledWith(expect.objectContaining({ url: due.url }));
      expect((mockStorage.snoooze_v2 as TestStorageV2).schedule).toEqual({ [future.popTime]: ['future'] });
    });

    it('snooze during startup recovery is kept', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = {
        [backupKey]: createV2Data({ t1 }, { [t1.popTime]: ['t1'] }).snoooze_v2,
        snoooze_v2: { version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1', 'deleted'] } },
        settings: {},
      };

      // Hold recovery after it has read the corrupt snapshot, before it writes
      const localGet = chrome.storage.local.get as ReturnType<typeof vi.fn>;
      const realGet = localGet.getMockImplementation() as (key: string | string[] | null) => Promise<unknown>;
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      let held = false;
      localGet.mockImplementation(async (key: string | string[] | null) => {
        const value = await realGet(key);
        if (key === null && !held) {
          held = true;
          await gate;
        }
        return value;
      });

      const initPromise = initStorage();
      await vi.advanceTimersByTimeAsync(0);
      expect(held).toBe(true);

      const popTime = MOCK_TIME + 9000;
      const snoozePromise = snooze({ id: 5, url: TAB_URL }, popTime);
      await vi.advanceTimersByTimeAsync(0);
      const storedWhileHeld = mockStorage.snoooze_v2 as TestStorageV2;
      expect(Object.values(storedWhileHeld.items).some(i => i.popTime === popTime)).toBe(false);

      release();
      await Promise.all([initPromise, snoozePromise]);

      const stored = mockStorage.snoooze_v2 as TestStorageV2;
      const added = Object.values(stored.items).find(i => i.popTime === popTime);
      expect(added).toBeDefined();
      expect(stored.schedule[String(popTime)]).toEqual([added!.id]);
      expect(stored.items.t1).toBeDefined();
    });

    it.each([['a string', 'broken'], ['an array', []]])('getSnoozedTabsV2 falls back to a valid backup when items is %s', async (_label, items) => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      const backup = { version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } };
      mockStorage = { [backupKey]: backup, snoooze_v2: { items, schedule: {} } };

      const result = await getSnoozedTabsV2();

      expect(result.items).toEqual({ t1 });
      expect(mockStorage.snoooze_v2).toEqual(backup);
    });

    it('handleFailedTabs skips items removed during restore', async () => {
      const t1 = createItem('t1', MOCK_TIME - 1000);
      mockStorage = createV2Data({ t1 }, { [t1.popTime]: ['t1'] });
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
      // The user removes the item while its restore keeps failing
      (chrome.tabs.create as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        mockStorage.snoooze_v2 = { items: {}, schedule: {} };
        throw new Error('Failed tab');
      });

      const popPromise = popCheck();
      await vi.runAllTimersAsync();
      await popPromise;

      expect(validateSnoozedTabsV2(mockStorage.snoooze_v2).valid).toBe(true);
      // Nothing left to retry, so no retry notification or failed-tab dialog data
      expect(chrome.notifications.create).not.toHaveBeenCalledWith('restore-failed', expect.anything());
      expect(chrome.storage.session.set).not.toHaveBeenCalledWith(expect.objectContaining({ failedRestoreTabs: expect.anything() }));
    });

    it('snooze as the first operation on unusable items keeps the backup tabs', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = {
        [backupKey]: { version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } },
        snoooze_v2: { items: 'broken', schedule: {} },
      };

      await snooze({ id: 5, url: TAB_URL }, MOCK_TIME + 9000);

      const stored = mockStorage.snoooze_v2 as TestStorageV2;
      expect(stored.items.t1).toEqual(t1);
      expect(Object.values(stored.items).some(i => i.popTime === MOCK_TIME + 9000)).toBe(true);
      expect(validateSnoozedTabsV2(stored).valid).toBe(true);
    });

    it('the alarm path alone restores by item popTime', async () => {
      const due = createItem('due', MOCK_TIME - 1000);
      const future = createItem('future', MOCK_TIME + 60000);
      // No initStorage or UI read first; buckets disagree with popTime
      mockStorage = createV2Data({ due, future }, { NaN: ['due'], [MOCK_TIME - 5000]: ['future'] });
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });

      const popPromise = popCheck();
      await vi.runAllTimersAsync();
      await popPromise;

      expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.create).toHaveBeenCalledWith(expect.objectContaining({ url: due.url }));
      expect((mockStorage.snoooze_v2 as TestStorageV2).schedule).toEqual({ [future.popTime]: ['future'] });
    });

    it('a repaired item in group "constructor" restores without blocking other due tabs', async () => {
      const grouped = createItem('grouped', MOCK_TIME - 2000, { groupId: 'constructor' });
      const other = createItem('other', MOCK_TIME - 1000);
      // "grouped" is in no bucket, so the read repairs the schedule and it becomes due
      mockStorage = createV2Data({ grouped, other }, { [other.popTime]: ['other'] });
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
      (chrome.windows.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 2, tabs: [{}] });

      const popPromise = popCheck();
      await vi.runAllTimersAsync();
      await popPromise;

      expect(chrome.windows.create).toHaveBeenCalledWith(expect.objectContaining({ url: [grouped.url] }));
      expect(chrome.tabs.create).toHaveBeenCalledWith(expect.objectContaining({ url: other.url }));
      expect((mockStorage.snoooze_v2 as TestStorageV2).items).toEqual({});
    });

    it('a stored null is recovered from backup on read and on startup', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      const backup = { version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } };

      mockStorage = { [backupKey]: backup, snoooze_v2: null };
      expect((await getSnoozedTabsV2()).items).toEqual({ t1 });

      mockStorage = { [backupKey]: backup, snoooze_v2: null, settings: {} };
      await initStorage();
      expect((mockStorage.snoooze_v2 as TestStorageV2).items).toEqual({ t1 });
    });

    it('startup announces a repair whose own write failed once', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = { snoooze_v2: { version: 2, items: { t1 }, schedule: { NaN: ['t1'] } }, settings: {} };
      const localSet = chrome.storage.local.set as ReturnType<typeof vi.fn>;
      const realSet = localSet.getMockImplementation() as (obj: Record<string, unknown>) => Promise<void>;
      let failed = false;
      localSet.mockImplementation(async (obj: Record<string, unknown>) => {
        if (obj.snoooze_v2 && !failed) { failed = true; throw new Error('transient'); }
        return realSet(obj);
      });

      await initStorage();

      expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } });
      expect(chrome.storage.session.set).toHaveBeenCalledWith({ pendingRecoveryNotification: 1 });
    });

    it('a repair on read queues the recovery notification', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = createV2Data({ t1 }, { NaN: ['t1'] });

      await getSnoozedTabsV2();
      expect(chrome.storage.session.set).toHaveBeenCalledWith({ pendingRecoveryNotification: 1 });

      (chrome.storage.session.set as ReturnType<typeof vi.fn>).mockClear();
      await getSnoozedTabsV2();
      expect(chrome.storage.session.set).not.toHaveBeenCalled();
    });

    it('a recovered versionless backup is returned and stored with version 2', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = {
        [backupKey]: { items: { t1 }, schedule: { [t1.popTime]: ['t1'] } },
        snoooze_v2: { items: 'broken', schedule: {} },
      };

      const result = await getSnoozedTabsV2();

      expect(result.version).toBe(2);
      expect((mockStorage.snoooze_v2 as TestStorageV2).version).toBe(2);
    });

    it('a malformed bucket entry in current data is repaired from current items', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = { snoooze_v2: { version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1', { toString: null }] } } };

      const result = await getSnoozedTabsV2();

      const expected = { version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } };
      expect(result).toEqual(expected);
      expect(mockStorage.snoooze_v2).toEqual(expected);
    });

    it('a malformed bucket in the newest backup falls back to the older valid backup', async () => {
      const older = createItem('older', MOCK_TIME + 1000);
      const newer = createItem('newer', MOCK_TIME + 2000);
      const olderBackup = { version: 2, items: { older }, schedule: { [older.popTime]: ['older'] } };
      mockStorage = {
        snoozedTabs_backup_100: olderBackup,
        snoozedTabs_backup_200: { version: 2, items: { newer }, schedule: { [newer.popTime]: ['newer', { toString: null }] } },
        snoooze_v2: { items: 'broken', schedule: {} },
      };

      const result = await getSnoozedTabsV2();

      expect(result).toEqual(olderBackup);
      expect(mockStorage.snoooze_v2).toEqual(olderBackup);
    });

    it('a broken live item named "constructor" is replaced by its backup copy', async () => {
      const ctor = createItem('constructor', MOCK_TIME + 1000);
      mockStorage = {
        [backupKey]: { version: 2, items: { constructor: ctor }, schedule: { [ctor.popTime]: ['constructor'] } },
        snoooze_v2: { version: 2, items: { constructor: { ...ctor, popTime: NaN } }, schedule: {} },
      };

      const result = await getSnoozedTabsV2();

      expect(Object.hasOwn(result.items, 'constructor')).toBe(true);
      expect(result.schedule).toEqual({ [ctor.popTime]: ['constructor'] });
    });

    it.each([[false], [0]])('a stored %s with legacy data still migrates the legacy tabs', async (v2) => {
      mockStorage = {
        snoooze_v2: v2,
        snoozedTabs: { tabCount: 1, [MOCK_TIME + 1000]: [{ id: 'legacy', url: TAB_URL, popTime: MOCK_TIME + 1000, creationTime: 1 }] },
        settings: {},
      };

      await initStorage();

      expect(Object.keys((mockStorage.snoooze_v2 as TestStorageV2).items)).toEqual(['legacy']);
    });

    it('an explicit null with legacy data still migrates the legacy tabs', async () => {
      mockStorage = {
        snoooze_v2: null,
        snoozedTabs: { tabCount: 1, [MOCK_TIME + 1000]: [{ id: 'legacy', url: TAB_URL, popTime: MOCK_TIME + 1000, creationTime: 1 }] },
        settings: {},
      };

      await getSnoozedTabsV2();
      await initStorage();

      const stored = mockStorage.snoooze_v2 as TestStorageV2;
      expect(Object.keys(stored.items)).toEqual(['legacy']);
      expect(mockStorage.snoozedTabs_legacy_backup).toBeUndefined();
    });

    it('a rebuilt backup is stored as V2 even if tagged otherwise, and survives startup', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = {
        // V2-shaped but tagged version 1, with a dangling ID: needs sanitizing
        [backupKey]: { version: 1, items: { t1 }, schedule: { [t1.popTime]: ['t1', 'dangling'] } },
        snoooze_v2: { items: 'broken', schedule: {} },
        settings: {},
      };

      await initStorage();

      expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } });
    });

    it('a truthy corrupt V2 value with leftover legacy data still recovers the V2 backup', async () => {
      const recent = createItem('recent', MOCK_TIME + 1000);
      mockStorage = {
        [backupKey]: { version: 2, items: { recent }, schedule: { [recent.popTime]: ['recent'] } },
        snoooze_v2: 'corrupt',
        snoozedTabs: { tabCount: 1, [MOCK_TIME + 5000]: [{ id: 'legacy', url: TAB_URL, popTime: MOCK_TIME + 5000, creationTime: 1 }] },
        settings: {},
      };

      await initStorage();

      expect(Object.keys((mockStorage.snoooze_v2 as TestStorageV2).items)).toEqual(['recent']);
    });

    it('a broken live item with ID "__proto__" is replaced by its backup copy', async () => {
      const proto = createItem('__proto__', MOCK_TIME + 1000);
      // JSON.parse makes "__proto__" an own key, as stored data would have it
      const live = JSON.parse(`{"version":2,"items":{"__proto__":${JSON.stringify({ ...proto, popTime: 'bad' })}},"schedule":{}}`);
      const backup = JSON.parse(`{"version":2,"items":{"__proto__":${JSON.stringify(proto)}},"schedule":{"${proto.popTime}":["__proto__"]}}`);
      mockStorage = { [backupKey]: backup, snoooze_v2: live };

      const result = await getSnoozedTabsV2();

      expect(Object.hasOwn(result.items, '__proto__')).toBe(true);
      expect(Object.getOwnPropertyDescriptor(result.items, '__proto__')?.value).toEqual(proto);
      expect(result.schedule).toEqual({ [proto.popTime]: ['__proto__'] });
      expect(Object.hasOwn((mockStorage.snoooze_v2 as TestStorageV2).items, '__proto__')).toBe(true);
    });

    it('a future-version store that fails the V2 check is read back as V2 with all items', async () => {
      // Future versions are unsupported (no downgrade path): rebuilt data is V2, as base already did for invalid data
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = { snoooze_v2: { version: 3, items: { t1 }, schedule: { [t1.popTime + 1]: ['t1'] } } };

      const result = await getSnoozedTabsV2();

      expect(result).toEqual({ version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } });
    });

    it.each([[1], [3]])('a fully valid backup tagged version %s is restored as V2 and survives startup', async (version) => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = {
        [backupKey]: { version, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } },
        snoooze_v2: { items: 'broken', schedule: {} },
        settings: {},
      };

      await initStorage();

      expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } });
    });

    describe('legacy data next to an empty V2 store', () => {
      const legacyTab = { id: 'legacy', url: TAB_URL, popTime: MOCK_TIME + 5000, creationTime: 1 };
      const legacy = { tabCount: 1, [MOCK_TIME + 5000]: [legacyTab] };

      it('a snooze before startup builds on the migrated legacy tabs', async () => {
        mockStorage = { snoozedTabs: legacy, settings: {} };

        await snooze({ id: 5, url: TAB_URL }, MOCK_TIME + 9000);

        const stored = mockStorage.snoooze_v2 as TestStorageV2;
        expect(stored.items.legacy).toBeDefined();
        expect(Object.values(stored.items).some(i => i.popTime === MOCK_TIME + 9000)).toBe(true);
        expect(validateSnoozedTabsV2(stored).valid).toBe(true);
        expect(mockStorage.snoozedTabs).toBeUndefined();
        expect(mockStorage.snoozedTabs_legacy_backup).toBeUndefined();
        expect(chrome.storage.session.set).not.toHaveBeenCalledWith(expect.objectContaining({ pendingRecoveryNotification: expect.anything() }));

        await initStorage();
        expect(mockStorage.snoooze_v2).toEqual(stored);
      });

      it('a null legacy entry does not block migration on the first snooze', async () => {
        mockStorage = { snoozedTabs: { [MOCK_TIME + 5000]: [null, legacyTab] }, settings: {} };

        await snooze({ id: 5, url: TAB_URL }, MOCK_TIME + 9000);

        const stored = mockStorage.snoooze_v2 as TestStorageV2;
        expect(stored.items.legacy).toBeDefined();
        expect(Object.values(stored.items).some(i => i.popTime === MOCK_TIME + 9000)).toBe(true);
      });

      it.each([['snooze first', true], ['startup first', false]])('legacy tabs are merged with backup-only tabs (%s)', async (_label, snoozeFirst) => {
        const recent = createItem('recent', MOCK_TIME + 1000);
        mockStorage = {
          [backupKey]: { version: 2, items: { recent }, schedule: { [recent.popTime]: ['recent'] } },
          snoooze_v2: null,
          snoozedTabs: legacy,
          settings: {},
        };

        if (snoozeFirst) await snooze({ id: 5, url: TAB_URL }, MOCK_TIME + 9000);
        await initStorage();

        // Neither source is a superset of the other, so both are kept
        const stored = mockStorage.snoooze_v2 as TestStorageV2;
        expect(stored.items.legacy).toBeDefined();
        expect(stored.items.recent).toEqual(recent);
        expect(Object.values(stored.items).some(i => i.popTime === MOCK_TIME + 9000)).toBe(snoozeFirst);
        expect(validateSnoozedTabsV2(stored).valid).toBe(true);
        expect(mockStorage.snoozedTabs).toBeUndefined();
        expect(mockStorage.snoozedTabs_legacy_backup).toBeUndefined();
        expect(chrome.storage.session.set).toHaveBeenCalledWith({ pendingRecoveryNotification: 2 });
      });

      it('legacy wins an id clash with a backup item', async () => {
        const clash = createItem('legacy', MOCK_TIME + 1000, { url: 'https://backup.example' });
        mockStorage = {
          [backupKey]: { version: 2, items: { legacy: clash }, schedule: { [clash.popTime]: ['legacy'] } },
          snoozedTabs: legacy,
          settings: {},
        };

        await initStorage();

        const stored = mockStorage.snoooze_v2 as TestStorageV2;
        expect(Object.keys(stored.items)).toEqual(['legacy']);
        expect(stored.items.legacy.url).toBe(TAB_URL);
        expect(stored.schedule).toEqual({ [MOCK_TIME + 5000]: ['legacy'] });
      });

      it('a failed save keeps the legacy tabs in place', async () => {
        const recent = createItem('recent', MOCK_TIME + 1000);
        mockStorage = {
          [backupKey]: { version: 2, items: { recent }, schedule: { [recent.popTime]: ['recent'] } },
          snoozedTabs: legacy,
          settings: {},
        };
        (chrome.storage.local.set as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));

        await expect(initStorage()).rejects.toThrow('quota');

        expect(mockStorage.snoozedTabs).toEqual(legacy);
        expect(mockStorage.snoozedTabs_legacy_backup).toBeUndefined();
      });

      it.each([
        ['a V1-shaped backup', { tabCount: 1, [MOCK_TIME + 7000]: [{ url: TAB_URL, popTime: MOCK_TIME + 7000, creationTime: 1 }] }],
        ['an empty V2 backup', { version: 2, items: {}, schedule: {} }],
      ])('legacy is migrated when the only backup is %s', async (_label, backup) => {
        mockStorage = { [backupKey]: backup, snoozedTabs: legacy, settings: {} };

        await initStorage();

        expect(Object.keys((mockStorage.snoooze_v2 as TestStorageV2).items)).toEqual(['legacy']);
        expect(chrome.storage.session.set).not.toHaveBeenCalledWith(expect.objectContaining({ pendingRecoveryNotification: expect.anything() }));
      });
    });

    describe('V2 key absent without legacy data', () => {
      it('recovers the backup tabs', async () => {
        const t1 = createItem('t1', MOCK_TIME + 1000);
        mockStorage = { [backupKey]: { version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } }, settings: {} };

        await initStorage();

        expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: { t1 }, schedule: { [t1.popTime]: ['t1'] } });
        expect(chrome.storage.session.set).toHaveBeenCalledWith({ pendingRecoveryNotification: 1 });
      });

      it.each([
        ['an empty V2 backup', { version: 2, items: {}, schedule: {} }],
        ['a backup with no usable tab', { version: 2, items: { x: { url: 'not a url' } }, schedule: {} }],
      ])('is a fresh install when the only backup is %s', async (_label, backup) => {
        mockStorage = { [backupKey]: backup, settings: {} };

        await initStorage();

        expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: {}, schedule: {} });
        expect(chrome.storage.session.set).not.toHaveBeenCalledWith(expect.objectContaining({ pendingRecoveryNotification: expect.anything() }));
      });
    });

    it('a read repair is backed up after the debounce', async () => {
      const fresh = createItem('fresh', MOCK_TIME + 1000);
      // "fresh" is in no backup yet; its bucket is broken
      mockStorage = { snoooze_v2: { version: 2, items: { fresh }, schedule: { NaN: ['fresh'] } } };

      await getSnoozedTabsV2();
      await vi.advanceTimersByTimeAsync(2000);

      const backups = Object.keys(mockStorage).filter(k => k.startsWith('snoozedTabs_backup_'));
      expect(backups).toHaveLength(1);
      expect((mockStorage[backups[0]] as TestStorageV2).items.fresh).toEqual(fresh);
    });

    it('the queued backup is a snapshot, unaffected by later in-memory changes', async () => {
      const fresh = createItem('fresh', MOCK_TIME + 1000);
      mockStorage = { snoooze_v2: { version: 2, items: { fresh }, schedule: { NaN: ['fresh'] } } };

      const repaired = await getSnoozedTabsV2();
      // e.g. a writer that then fails to save
      repaired.schedule[String(fresh.popTime)].push('uncommitted');
      await vi.advanceTimersByTimeAsync(2000);

      const backups = Object.keys(mockStorage).filter(k => k.startsWith('snoozedTabs_backup_'));
      expect(backups).toHaveLength(1);
      expect(mockStorage[backups[0]]).toEqual({ version: 2, items: { fresh }, schedule: { [fresh.popTime]: ['fresh'] } });
    });

    it('handleFailedTabs skips a removed item named "constructor"', async () => {
      const ctor = createItem('constructor', MOCK_TIME - 1000);
      mockStorage = createV2Data({ constructor: ctor }, { [ctor.popTime]: ['constructor'] });
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
      (chrome.tabs.create as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        mockStorage.snoooze_v2 = { version: 2, items: {}, schedule: {} };
        throw new Error('Failed tab');
      });

      const popPromise = popCheck();
      await vi.runAllTimersAsync();
      await popPromise;

      expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: {}, schedule: {} });
    });

    it('a repair write rejected at quota still lets a deletion save the smaller store', async () => {
      const keep = createItem('keep', MOCK_TIME + 1000);
      const drop = createItem('drop', MOCK_TIME + 2000);
      mockStorage = { snoooze_v2: { version: 2, items: { keep, drop }, schedule: {} } };
      const localSet = chrome.storage.local.set as ReturnType<typeof vi.fn>;
      const realSet = localSet.getMockImplementation() as (obj: Record<string, unknown>) => Promise<void>;
      // Quota: any write holding both tabs fails
      localSet.mockImplementation(async (obj: Record<string, unknown>) => {
        const v2 = obj.snoooze_v2 as TestStorageV2 | undefined;
        if (v2 && Object.keys(v2.items).length > 1) throw new Error('QUOTA_BYTES quota exceeded');
        return realSet(obj);
      });

      const listed = await getSnoozedTabsV2();
      expect(Object.keys(listed.items).sort()).toEqual(['drop', 'keep']);

      // The repair never committed, so no "recovered" notice is queued for it
      expect(chrome.storage.session.set).not.toHaveBeenCalledWith(expect.objectContaining({ pendingRecoveryNotification: expect.anything() }));

      await removeSnoozedTabWrapper(drop);
      expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: { keep }, schedule: { [keep.popTime]: ['keep'] } });
    });

    it('snooze rejects an invalid popTime', async () => {
      for (const popTime of [NaN, 8_640_000_000_000_001]) {
        await expect(snooze({ id: 7, url: TAB_URL }, popTime)).rejects.toThrow();
      }
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
      expect(chrome.tabs.remove).not.toHaveBeenCalled();
    });
  });

  it('startup removes a legacy archive left by an older version', async () => {
    mockStorage = { snoooze_v2: { version: 2, items: {}, schedule: {} }, snoozedTabs_legacy_backup: { tabCount: 1 }, settings: {} };

    await initStorage();

    expect(mockStorage).not.toHaveProperty('snoozedTabs_legacy_backup');
  });

  describe('clearAllSnoozedTabs (Delete All)', () => {
    it('leaves no copy of a cleared tab, even after a pending backup and a later corruption', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      mockStorage = {
        snoozedTabs_backup_100: createV2Data({ t1 }, { [t1.popTime]: ['t1'] }).snoooze_v2,
        snoozedTabs: { tabCount: 1, [MOCK_TIME + 5000]: [{ id: 'legacy', url: TAB_URL, popTime: MOCK_TIME + 5000, creationTime: 1 }] },
        snoozedTabs_legacy_backup: { tabCount: 1 },
        settings: {},
      };
      // Migrates legacy, saves V2 and schedules a debounced backup of the pre-clear data
      await initStorage();

      await clearAllSnoozedTabs();
      await vi.runAllTimersAsync();

      expect(mockStorage.snoooze_v2).toEqual({ version: 2, items: {}, schedule: {} });
      expect(Object.keys(mockStorage).filter(k => k.startsWith('snoozedTabs'))).toEqual([]);

      mockStorage.snoooze_v2 = 'corrupt';
      expect((await getSnoozedTabsV2()).items).toEqual({});
    });

    it('a backup rotation already running when Delete All starts does not write after it', async () => {
      const t1 = createItem('t1', MOCK_TIME + 1000);
      const t2 = createItem('t2', MOCK_TIME + 2000);
      mockStorage = createV2Data({ t1, t2 }, { [t1.popTime]: ['t1'], [t2.popTime]: ['t2'] });
      // Schedules a debounced backup holding t2
      await removeSnoozedTabWrapper(t1);
      let release!: () => void;
      const gate = new Promise<void>(r => { release = r; });
      const get = chrome.storage.local.get as ReturnType<typeof vi.fn>;
      // Hold the rotation's read of all keys, so the clear starts while the rotation is in flight
      get.mockImplementationOnce(async () => { await gate; return { ...mockStorage }; });
      await vi.advanceTimersByTimeAsync(2000);
      expect(get).toHaveBeenLastCalledWith(null);

      const cleared = clearAllSnoozedTabs();
      await vi.advanceTimersByTimeAsync(0);
      release();
      await cleared;
      await vi.runAllTimersAsync();

      expect(Object.keys(mockStorage).filter(k => k.startsWith('snoozedTabs'))).toEqual([]);
    });
  });

  describe('removeSnoozedTabWrapper', () => {
    it('should not throw if storage is empty/null', async () => {
      (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
      // Test with minimal data to check defensive handling
      const tabToRemove = { id: 'missing' } as unknown as SnoozedItemV2;
      await expect(removeSnoozedTabWrapper(tabToRemove)).resolves.not.toThrow();
      // Should not set new data if nothing found (optimization) or set same data
      // Current implementation saves anyway if it loaded successfully
    });
  });

  describe('removeWindowGroup', () => {
    it('should not throw if storage is empty/null', async () => {
      (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
      await expect(removeWindowGroup('some-group-id')).resolves.not.toThrow();
    });
  });

  describe('a failed delete write', () => {
    const localSet = () => chrome.storage.local.set as ReturnType<typeof vi.fn>;
    const failWritesOnce = () => localSet().mockRejectedValueOnce(new Error('write failed'));

    // Only the rejected write happens: no fallback write commits the delete afterwards
    it('rejects removeSnoozedTabWrapper', async () => {
      const item = createItem('t1', MOCK_TIME + 3600000);
      mockStorage = createV2Data({ t1: item }, { [item.popTime]: ['t1'] });
      failWritesOnce();

      await expect(removeSnoozedTabWrapper(item)).rejects.toThrow('write failed');
      expect(localSet()).toHaveBeenCalledTimes(1);
    });

    it('rejects removeWindowGroup', async () => {
      const g1 = createItem('g1', MOCK_TIME + 3600000, { groupId: 'grp' });
      mockStorage = createV2Data({ g1 }, { [g1.popTime]: ['g1'] });
      failWritesOnce();

      await expect(removeWindowGroup('grp')).rejects.toThrow('write failed');
      expect(localSet()).toHaveBeenCalledTimes(1);
    });

    it('does not block the next storage operation', async () => {
      const item = createItem('t1', MOCK_TIME + 3600000);
      mockStorage = createV2Data({ t1: item }, { [item.popTime]: ['t1'] });
      failWritesOnce();

      await expect(removeSnoozedTabWrapper(item)).rejects.toThrow();
      await removeSnoozedTabWrapper(item);
      expect((mockStorage.snoooze_v2 as TestStorageV2).items.t1).toBeUndefined();
    });
  });

  describe('reinsertSnoozedItems (Undo delete)', () => {
    const stored = () => mockStorage.snoooze_v2 as TestStorageV2;

    it('puts a deleted tab back with its original id and popTime', async () => {
      const popTime = MOCK_TIME + 3600000;
      const item = createItem('t1', popTime, { title: 'Kept', index: 3 });
      mockStorage = createV2Data({ t1: item }, { [popTime]: ['t1'] });

      await removeSnoozedTabWrapper(item);
      expect(stored().items.t1).toBeUndefined();

      await reinsertSnoozedItems([item]);

      expect(stored().items.t1).toEqual(item);
      expect(stored().schedule[popTime]).toEqual(['t1']);
      expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
    });

    it('puts every tab of a deleted group back, keeping the group', async () => {
      const popTime = MOCK_TIME + 3600000;
      const g1 = createItem('g1', popTime, { groupId: 'grp', index: 0 });
      const g2 = createItem('g2', popTime, { groupId: 'grp', index: 1 });
      const other = createItem('o1', popTime);
      mockStorage = createV2Data({ g1, g2, o1: other }, { [popTime]: ['g1', 'g2', 'o1'] });

      await removeWindowGroup('grp');
      await reinsertSnoozedItems([g1, g2]);

      expect(stored().items).toEqual({ g1, g2, o1: other });
      expect([...stored().schedule[popTime]].sort()).toEqual(['g1', 'g2', 'o1']);
      expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
    });

    it('stores only the known, well-typed fields of a reinserted item (the payload comes from a page)', async () => {
      const popTime = MOCK_TIME + 3600000;
      const item = createItem('t1', popTime);
      mockStorage = createV2Data({}, {});

      const bad = { ...item, title: { x: 1 }, favicon: 42, groupId: ['g'], index: 'first', extra: 1 };
      await reinsertSnoozedItems([bad as unknown as SnoozedItemV2]);

      expect({ ...stored().items.t1 }).toEqual({ id: 't1', url: item.url, creationTime: item.creationTime, popTime });
    });

    it('skips an id that is already stored, so a repeated Undo adds no duplicate', async () => {
      const popTime = MOCK_TIME + 3600000;
      const item = createItem('t1', popTime);
      mockStorage = createV2Data({}, {});

      await reinsertSnoozedItems([item]);
      await reinsertSnoozedItems([item]);

      expect(stored().schedule[popTime]).toEqual(['t1']);
      expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
    });

    it('skips invalid or unrestorable entries from the page', async () => {
      const popTime = MOCK_TIME + 3600000;
      const good = createItem('ok', popTime);
      mockStorage = createV2Data({}, {});

      await reinsertSnoozedItems([
        createItem('bad-url', popTime, { url: 'chrome://settings' }),
        { id: 'no-poptime', url: TAB_URL, creationTime: 0 } as unknown as SnoozedItemV2,
        good,
      ]);

      expect(Object.keys(stored().items)).toEqual(['ok']);
      expect(stored().schedule[popTime]).toEqual(['ok']);
    });

    it('rejects when the save fails, so the page can report the failed Undo', async () => {
      mockStorage = createV2Data({}, {});
      (chrome.storage.local.set as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Storage full'));

      await expect(reinsertSnoozedItems([createItem('t1', MOCK_TIME + 3600000)])).rejects.toThrow('Storage full');
    });

    it('Undo after popTime: keeps the popTime and the next popCheck restores the tab', async () => {
      // Deleted before its popTime, undone after it passed
      const popTime = MOCK_TIME + 1000;
      const item = createItem('late', popTime);
      mockStorage = createV2Data({ late: item }, { [popTime]: ['late'] });
      await removeSnoozedTabWrapper(item);
      vi.setSystemTime(popTime + 60000);

      await reinsertSnoozedItems([item]);
      expect(stored().items.late.popTime).toBe(popTime);

      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 999 });
      const popPromise = popCheck();
      await vi.runAllTimersAsync();
      await popPromise;

      expect(chrome.tabs.create).toHaveBeenCalledWith(expect.objectContaining({ url: TAB_URL }));
      expect(stored().items.late).toBeUndefined();
    });
  });

  describe('restoreWindowGroup', () => {
    it('should not throw if storage is empty/null', async () => {
      (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({});
      await expect(restoreWindowGroup('some-group-id')).resolves.not.toThrow();
      expect(chrome.windows.create).not.toHaveBeenCalled();
    });

    it('should preserve storage if restoration is partial (tab count mismatch)', async () => {
        const now = Date.now();
        const pastTime = now - 1000;
        const groupId = 'partial-fail-group';

        const item1 = createItem('t1', pastTime, { groupId });
        const item2 = createItem('t2', pastTime, { groupId });

        mockStorage = createV2Data(
            { 't1': item1, 't2': item2 },
            { [pastTime]: ['t1', 't2'] }
        );
        (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);

        // Mock partial success (only 1 tab restored)
        (chrome.windows.create as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: 999,
            tabs: [{ id: 100, url: TAB_URL }] // Only 1 tab
        });

        const restore = restoreWindowGroup(groupId);
        await vi.runAllTimersAsync();
        await restore;

        expect(chrome.windows.create).toHaveBeenCalled();
        // The partial window is closed, so the user is not left with a half-restored group
        expect(chrome.windows.remove).toHaveBeenCalledWith(999);

        // Ensure NO storage update (preservation)
        // If removeWindowGroup was called, it would call set.
        // We expect it NOT to be called.
        // HOWEVER, restoreWindowGroup does not call set loop unless it removes.
        // So checking if set was called is valid if we assume internal implementation prevents write on failure.
        // Actually `restoreWindowGroup` logic calls `removeWindowGroup` only on success.
        // `removeWindowGroup` calls `set`.
        expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });

    const getStoredItems = () => (mockStorage.snoooze_v2 as TestStorageV2).items;

    it('waits for a running popCheck instead of opening the group a second time', async () => {
      const pastTime = Date.now() - 1000;
      const groupId = 'g-overlap';
      mockStorage = createV2Data(
        { t1: createItem('t1', pastTime, { groupId }), t2: createItem('t2', pastTime, { groupId }) },
        { [pastTime]: ['t1', 't2'] }
      );
      let openWindow!: () => void;
      (chrome.windows.create as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise(resolve => {
        openWindow = () => resolve({ id: 1, tabs: [{}, {}] });
      }));

      const pop = popCheck();
      await vi.waitFor(() => expect(chrome.windows.create).toHaveBeenCalledTimes(1));
      const manual = restoreWindowGroup(groupId);
      await vi.advanceTimersByTimeAsync(0);
      // The manual restore must not open its own window while popCheck is still opening the group
      expect(chrome.windows.create).toHaveBeenCalledTimes(1);

      openWindow();
      await pop;
      await manual;

      // popCheck restored the group, so the manual restore found nothing left to open
      expect(chrome.windows.create).toHaveBeenCalledTimes(1);
      expect(getStoredItems()).toEqual({});
    });

    it('popCheck skips while a manual group restore is opening its window', async () => {
      const pastTime = Date.now() - 1000;
      const groupId = 'g-manual-first';
      mockStorage = createV2Data(
        { t1: createItem('t1', pastTime, { groupId }) },
        { [pastTime]: ['t1'] }
      );
      let openWindow!: () => void;
      (chrome.windows.create as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise(resolve => {
        openWindow = () => resolve({ id: 1, tabs: [{}] });
      }));

      const manual = restoreWindowGroup(groupId);
      await vi.waitFor(() => expect(chrome.windows.create).toHaveBeenCalledTimes(1));
      await expect(popCheck()).resolves.toBe(0);

      openWindow();
      await manual;
      expect(chrome.windows.create).toHaveBeenCalledTimes(1);
      expect(getStoredItems()).toEqual({});
    });
  });

  describe('snooze (Critical: save before close)', () => {
    it('should save to storage BEFORE removing tab', async () => {
      const tab = { id: 1, url: 'http://test.com', title: 'Test' };
      const popTime = Date.now() + 3600000;
      const callOrder: string[] = [];

      (chrome.storage.local.set as ReturnType<typeof vi.fn>).mockImplementation(() => {
        callOrder.push('storage.set');
        return Promise.resolve();
      });
      (chrome.tabs.remove as ReturnType<typeof vi.fn>).mockImplementation(() => {
        callOrder.push('tabs.remove');
        return Promise.resolve();
      });
      (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(createV2Data());

      await snooze(tab, popTime);

      expect(callOrder).toEqual(['storage.set', 'tabs.remove']);
    });

    it('should ignore and NOT snooze restricted URLs', async () => {
      const restrictedTab = { id: 99, url: 'chrome://extensions', title: 'Extensions' };
      const popTime = Date.now() + 3600000;

      (chrome.storage.local.set as ReturnType<typeof vi.fn>).mockClear();
      (chrome.tabs.remove as ReturnType<typeof vi.fn>).mockClear();

      await snooze(restrictedTab, popTime);

      expect(chrome.storage.local.set).not.toHaveBeenCalled();
      expect(chrome.tabs.remove).not.toHaveBeenCalled();
    });
  });

  describe('popCheck (Restoration Safety)', () => {
    // Helper to run popCheck with timer advancement for retry logic
    async function runPopCheckWithTimers(totalDelayMs = 700) {
      const popCheckPromise = popCheck();
      for (let elapsed = 0; elapsed < totalDelayMs; elapsed += 50) {
        await vi.advanceTimersByTimeAsync(50);
      }
      await vi.runAllTimersAsync();
      return popCheckPromise;
    }

    it('should NOT remove tabs from storage if restoration fails', async () => {
      const now = Date.now();
      const pastTime = now - 1000;
      const id = 't1';
      const item = createItem(id, pastTime);

      mockStorage = createV2Data({ [id]: item }, { [pastTime]: [id] });
      (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);

      // Failures - all retries will fail
      (chrome.tabs.create as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Failed tab'));
      (chrome.windows.create as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Failed win'));
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 999 });

      await runPopCheckWithTimers();

      // Tab should still exist (rescheduled to future time after failed retries)
      const mockCalls = (chrome.storage.local.set as ReturnType<typeof vi.fn>).mock.calls as Array<[Record<string, unknown>]>;
      const v2SetCalls = mockCalls.filter((c) => c[0].snoooze_v2);
      if (v2SetCalls.length > 0) {
        const lastV2Call = v2SetCalls[v2SetCalls.length - 1][0].snoooze_v2 as TestStorageV2;
        expect(lastV2Call.items[id]).toBeDefined();
      }
    });
  });

  // Stores saved before the allowlist (0.3.5 and earlier) can hold structurally valid items
  // with URLs that can no longer be snoozed; a read must drop them, not hand them to a restore
  describe('stored URLs outside the allowlist', () => {
    it('popCheck opens the allowlisted item and never the other one', async () => {
      const ok = createItem('ok', MOCK_TIME - 1000);
      const bad = createItem('bad', MOCK_TIME - 1000, { url: 'data:text/html,x' });
      mockStorage = { ...createV2Data({ ok, bad }, { [MOCK_TIME - 1000]: ['ok', 'bad'] }), settings: {} };
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 999 });

      const popPromise = popCheck();
      await vi.runAllTimersAsync();
      await popPromise;

      const opened = [
        ...(chrome.tabs.create as ReturnType<typeof vi.fn>).mock.calls.map(c => c[0].url),
        ...(chrome.windows.create as ReturnType<typeof vi.fn>).mock.calls.flatMap(c => [c[0]?.url].flat()),
      ];
      expect(opened).toContain(ok.url);
      expect(opened).not.toContain(bad.url);
      expect(chrome.storage.session.set).toHaveBeenCalledWith(expect.objectContaining({ pendingRecoveryNotification: expect.anything() }));
    });

    it('a structurally valid backup with such an item is not adopted as is', async () => {
      const ok = createItem('ok', MOCK_TIME + 1000);
      const bad = createItem('bad', MOCK_TIME + 1000, { url: 'view-source:https://example.com' });
      mockStorage = {
        snoozedTabs_backup_100: createV2Data({ ok, bad }, { [MOCK_TIME + 1000]: ['ok', 'bad'] }).snoooze_v2,
        snoooze_v2: { items: 'broken', schedule: {} },
        settings: {},
      };

      const result = await getSnoozedTabsV2();

      expect(Object.keys(result.items)).toEqual(['ok']);
    });
  });

  it('should handle storage failure gracefully even if tab is removed', async () => {
    const tab = { id: 1, url: 'http://test.com', title: 'Test' };
    const popTime = Date.now() + 3600000;

    (chrome.storage.local.set as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Storage full'));
    (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(createV2Data());

    await expect(snooze(tab, popTime)).rejects.toThrow();
    expect(chrome.tabs.remove).not.toHaveBeenCalled();
  });

  it('should correctly cleanup ONLY successfully restored tabs', async () => {
      // Helper to run popCheck with timer advancement for retry logic
      async function runPopCheckWithTimers(totalDelayMs = 700) {
        const popCheckPromise = popCheck();
        for (let elapsed = 0; elapsed < totalDelayMs; elapsed += 50) {
          await vi.advanceTimersByTimeAsync(50);
        }
        await vi.runAllTimersAsync();
        return popCheckPromise;
      }

      const now = Date.now();
      const pastTime = now - 1000;

      const i1 = createItem('t1', pastTime, { url: 'http://ok.com' });
      const i2 = createItem('t2', pastTime, { url: 'http://fail.com' });

      mockStorage = createV2Data(
          { 't1': i1, 't2': i2 },
          { [pastTime]: ['t1', 't2'] }
      );
      (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);
      (chrome.windows.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 100 });
      (chrome.windows.getLastFocused as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 100 });

      // Succeed for t1 always, Fail for t2 always (all retries will fail)
      (chrome.tabs.create as ReturnType<typeof vi.fn>).mockImplementation((opts: { url?: string }) => {
          if (opts.url === 'http://ok.com') return Promise.resolve({});
          return Promise.reject(new Error('Failed'));
      });

      await runPopCheckWithTimers();

      const mockCalls = (chrome.storage.local.set as ReturnType<typeof vi.fn>).mock.calls as Array<[Record<string, unknown>]>;
      const v2SetCalls = mockCalls.filter((c) => c[0].snoooze_v2);
      expect(v2SetCalls.length).toBeGreaterThan(0);

      // Find the final state - t1 removed, t2 rescheduled (still exists)
      const lastV2Call = v2SetCalls[v2SetCalls.length - 1][0].snoooze_v2 as TestStorageV2;
      expect(lastV2Call.items['t1']).toBeUndefined();
      expect(lastV2Call.items['t2']).toBeDefined();
  });

  it('should NOT remove tabs from storage if window creation partially fails', async () => {
      // Helper to run popCheck with timer advancement for retry logic
      async function runPopCheckWithTimers(totalDelayMs = 700) {
        const popCheckPromise = popCheck();
        for (let elapsed = 0; elapsed < totalDelayMs; elapsed += 50) {
          await vi.advanceTimersByTimeAsync(50);
        }
        await vi.runAllTimersAsync();
        return popCheckPromise;
      }

      const now = Date.now();
      const pastTime = now - 1000;
      const groupId = 'g1';

      const i1 = createItem('t1', pastTime, { groupId });
      const i2 = createItem('t2', pastTime, { groupId }); // Ignored by partial restore

      mockStorage = createV2Data(
          { 't1': i1, 't2': i2 },
          { [pastTime]: ['t1', 't2'] }
      );
      (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);

      // Partial success - only 1 tab created instead of 2 (all retries will fail validation)
      (chrome.windows.create as ReturnType<typeof vi.fn>).mockResolvedValue({
          id: 100,
          tabs: [{ id: 101, url: TAB_URL }] // Only 1 tab
      });

      await runPopCheckWithTimers();

      // Ensure both preserved (rescheduled after failed retries)
      const mockCalls = (chrome.storage.local.set as ReturnType<typeof vi.fn>).mock.calls as Array<[Record<string, unknown>]>;
      const v2SetCalls = mockCalls.filter((c) => c[0].snoooze_v2);
      if (v2SetCalls.length > 0) {
          const lastV2Call = v2SetCalls[v2SetCalls.length - 1][0].snoooze_v2 as TestStorageV2;
          expect(lastV2Call.items['t1']).toBeDefined();
          expect(lastV2Call.items['t2']).toBeDefined();
      }
  });

  describe('recoverFromBackup', () => {
      it('should prefer an older VALID backup over a newer INVALID backup', async () => {
          const validOld = createV2Data({ 't1': createItem('t1', MOCK_TIME) }, { [MOCK_TIME]: ['t1'] }).snoooze_v2;
          const invalidNew = { items: 'broken', schedule: {} };

          mockStorage = {
              'snoozedTabs_backup_100': validOld,  // Oldest
              'snoozedTabs_backup_200': invalidNew // Newest
          };
          (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);

          const result = await recoverFromBackup();

          expect(result.recovered).toBe(true);
          expect(result.tabCount).toBe(1);
          // Should save the valid old backup, with the schema version filled in
          expect(chrome.storage.local.set).toHaveBeenCalledWith(
              expect.objectContaining({ snoooze_v2: { ...validOld, version: 2 } })
          );
      });

      it('should prefer sanitized backup with MORE items over newer sanitized backup with FEWER items', async () => {
          // Backup A (Newest): Invalid structure, sanitizes to 0 items
          const backupA = { items: { 't1': { id: 't1' } }, schedule: {} }; // Missing required fields, sanitize clears it

          // Backup B (Middle): Invalid structure (orphaned ID), sanitizes to 1 item
          // Corrupt V2: schedule references t2, but t2 is valid. t3 is missing.
          const item2 = createItem('t2', MOCK_TIME);
          const backupB = {
              items: { 't2': item2 },
              schedule: { [MOCK_TIME]: ['t2', 'missing'] } // 'missing' dropped, t2 kept
          };

          // Backup C (Oldest): Invalid structure, sanitizes to 0 items
          const backupC = { items: 'invalid', schedule: {} };

          mockStorage = {
              'snoozedTabs_backup_300': backupA,
              'snoozedTabs_backup_200': backupB,
              'snoozedTabs_backup_100': backupC
          };
          (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);

          const result = await recoverFromBackup();

          expect(result.recovered).toBe(true);
          expect(result.sanitized).toBe(true);
          expect(result.tabCount).toBe(1); // Should pick Backup B

          // Should save the sanitized version of B with version field
          const expectedSaved = {
              version: 2,
              items: { 't2': item2 },
              schedule: { [MOCK_TIME]: ['t2'] }
          };
          expect(chrome.storage.local.set).toHaveBeenCalledWith(
              expect.objectContaining({ snoooze_v2: expectedSaved })
          );
      });

      it('should add version field when recovering from sanitized backup', async () => {
          const item = createItem('t1', MOCK_TIME);
          // Mock backup without version field (will need sanitization due to orphaned reference)
          const backupWithoutVersion = {
              items: { 't1': item },
              schedule: { [MOCK_TIME]: ['t1', 'orphaned-id'] } // Has orphaned reference, needs sanitization
          };

          mockStorage = {
              snoooze_v2: null, // Corrupted main storage
              snoozedTabs_backup_1234567890: backupWithoutVersion
          };
          (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockStorage);

          await recoverFromBackup();

          // Check that set was called with version: 2
          expect(chrome.storage.local.set).toHaveBeenCalledWith({
              snoooze_v2: expect.objectContaining({
                  version: 2,
                  items: expect.any(Object),
                  schedule: expect.any(Object)
              })
          });
      });
  });

  describe('storageLock race condition prevention', () => {
      it('importTabs should serialize with snooze via storageLock', async () => {
          // Setup: existing tab in storage
          const existingItem = createItem('existing-1', MOCK_TIME + 5000);
          mockStorage = createV2Data(
              { 'existing-1': existingItem },
              { [MOCK_TIME + 5000]: ['existing-1'] }
          );

          // Track operation order
          const operationOrder: string[] = [];
          let snoozeResolve: () => void;
          const snoozeBarrier = new Promise<void>(resolve => { snoozeResolve = resolve; });

          (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockImplementation(() => {
              return Promise.resolve({ snoooze_v2: mockStorage.snoooze_v2 });
          });

          (chrome.storage.local.set as ReturnType<typeof vi.fn>).mockImplementation(async (data: Record<string, unknown>) => {
              if (data.snoooze_v2) {
                  const v2 = data.snoooze_v2 as TestStorageV2;
                  // If this is from snooze (has new tab), add delay to simulate slow write
                  if (Object.keys(v2.items).some(id => id !== 'existing-1' && id !== 'import-1')) {
                      operationOrder.push('snooze-write-start');
                      await snoozeBarrier;
                      operationOrder.push('snooze-write-end');
                  } else if (v2.items['import-1']) {
                      operationOrder.push('import-write');
                  }
                  mockStorage.snoooze_v2 = v2;
              }
              return Promise.resolve();
          });

          // Start snooze operation (will be delayed at write)
          const snoozePromise = snooze(
              { id: 100, url: 'https://snooze.com', title: 'Snooze Tab' },
              MOCK_TIME + 10000
          );

          // Allow snooze to start and reach the write barrier
          await vi.advanceTimersByTimeAsync(10);

          // Start importTabs while snooze is blocked at write
          const importData = {
              version: 2,
              items: { 'import-1': createItem('import-1', MOCK_TIME + 20000) },
              schedule: { [MOCK_TIME + 20000]: ['import-1'] }
          };
          const importPromise = importTabs(importData);

          // Release snooze write
          snoozeResolve!();

          // Wait for both operations
          await snoozePromise;
          await importPromise;

          // If storageLock is properly used, snooze should complete before import starts
          // The final storage should contain ALL items: existing-1, new snoozed tab, and import-1
          const finalData = mockStorage.snoooze_v2 as TestStorageV2;
          expect(Object.keys(finalData.items)).toHaveLength(3);
          expect(finalData.items['existing-1']).toBeDefined();
          expect(finalData.items['import-1']).toBeDefined();
      });

      it('clearAllSnoozedTabs waits for a removal already writing', async () => {
          const existingItem = createItem('tab-to-remove', MOCK_TIME + 5000);
          mockStorage = createV2Data(
              { 'tab-to-remove': existingItem },
              { [MOCK_TIME + 5000]: ['tab-to-remove'] }
          );

          let removeResolve: () => void;
          const removeBarrier = new Promise<void>(resolve => { removeResolve = resolve; });
          const operationOrder: string[] = [];
          const set = chrome.storage.local.set as ReturnType<typeof vi.fn>;
          const write = (data: Record<string, unknown>) => { Object.assign(mockStorage, data); };
          // The first V2 write is the removal's: hold it until the clear has been called
          set.mockImplementationOnce(async (data: Record<string, unknown>) => {
              operationOrder.push('remove-write-start');
              await removeBarrier;
              operationOrder.push('remove-write-end');
              write(data);
          });
          set.mockImplementation(async (data: Record<string, unknown>) => {
              if (data.snoooze_v2) operationOrder.push('clear-write');
              write(data);
          });

          const removePromise = removeSnoozedTabWrapper(existingItem);
          await vi.advanceTimersByTimeAsync(10);
          const clearPromise = clearAllSnoozedTabs();
          removeResolve!();
          await removePromise;
          await clearPromise;

          expect(operationOrder).toEqual(['remove-write-start', 'remove-write-end', 'clear-write']);
      });

      it('concurrent importTabs calls should not lose data', async () => {
          // Setup: empty storage
          mockStorage = createV2Data({}, {});

          const writeOrder: string[] = [];

          (chrome.storage.local.get as ReturnType<typeof vi.fn>).mockImplementation(() => {
              return Promise.resolve({ snoooze_v2: mockStorage.snoooze_v2 });
          });

          (chrome.storage.local.set as ReturnType<typeof vi.fn>).mockImplementation(async (data: Record<string, unknown>) => {
              if (data.snoooze_v2) {
                  const v2 = data.snoooze_v2 as TestStorageV2;
                  writeOrder.push(`write:${Object.keys(v2.items).join(',')}`);
                  mockStorage.snoooze_v2 = v2;
              }
              return Promise.resolve();
          });

          // Two concurrent imports
          const import1 = {
              version: 2,
              items: { 'tab-a': createItem('tab-a', MOCK_TIME + 1000) },
              schedule: { [MOCK_TIME + 1000]: ['tab-a'] }
          };
          const import2 = {
              version: 2,
              items: { 'tab-b': createItem('tab-b', MOCK_TIME + 2000) },
              schedule: { [MOCK_TIME + 2000]: ['tab-b'] }
          };

          // Start both imports concurrently
          const [result1, result2] = await Promise.all([
              importTabs(import1),
              importTabs(import2)
          ]);

          expect(result1.success).toBe(true);
          expect(result2.success).toBe(true);

          // Final storage should contain BOTH tabs if storageLock works
          const finalData = mockStorage.snoooze_v2 as TestStorageV2;
          expect(Object.keys(finalData.items)).toHaveLength(2);
          expect(finalData.items['tab-a']).toBeDefined();
          expect(finalData.items['tab-b']).toBeDefined();
      });
  });

});
