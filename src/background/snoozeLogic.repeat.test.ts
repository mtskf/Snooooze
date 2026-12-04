import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  snooze,
  importTabs,
  getExportData,
  reinsertSnoozedItems,
  getSnoozedTabsV2,
} from './snoozeLogic';
import type { Repeat, SnoozedItemV2, StorageV2 } from '../types';
import { OTHER_TZ } from '../test/timezones';

// 2024-01-15 10:00 UTC, a Monday
const NOW = Date.UTC(2024, 0, 15, 10, 0);
const URL_A = 'https://example.com/a';
const WEEKDAYS: Repeat = { days: [1, 2, 3, 4, 5], minute: 540 };

let mockStorage: Record<string, unknown>;

const stored = () => mockStorage.snoooze_v2 as StorageV2;

const item = (id: string, popTime: number, overrides: Partial<SnoozedItemV2> = {}): SnoozedItemV2 => ({
  id,
  url: URL_A,
  creationTime: NOW - 3_600_000,
  popTime,
  ...overrides,
});

const setItems = (...items: SnoozedItemV2[]) => {
  const schedule: Record<string, string[]> = {};
  for (const i of items) (schedule[i.popTime] ??= []).push(i.id);
  mockStorage.snoooze_v2 = { version: 2, items: Object.fromEntries(items.map(i => [i.id, i])), schedule };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  mockStorage = { settings: { timezone: OTHER_TZ } };
  const pick = (keys: string | string[] | null) => {
    if (keys === null) return structuredClone(mockStorage);
    const out: Record<string, unknown> = {};
    for (const k of ([] as string[]).concat(keys)) if (k in mockStorage) out[k] = structuredClone(mockStorage[k]);
    return out;
  };
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        // Copies, like chrome.storage: a snapshot read earlier never sees later writes
        get: vi.fn(async (keys: string | string[] | null) => pick(keys)),
        set: vi.fn(async (obj: Record<string, unknown>) => { Object.assign(mockStorage, structuredClone(obj)); }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const k of ([] as string[]).concat(keys)) delete mockStorage[k];
        }),
        getBytesInUse: vi.fn().mockResolvedValue(100),
      },
      session: { set: vi.fn() },
    },
    tabs: { create: vi.fn().mockResolvedValue({}), remove: vi.fn().mockResolvedValue(undefined) },
    windows: {
      create: vi.fn(),
      get: vi.fn(),
      getLastFocused: vi.fn().mockResolvedValue({ id: 1 }),
      remove: vi.fn().mockResolvedValue(undefined),
    },
    notifications: { create: vi.fn() },
    runtime: { getURL: vi.fn((p: string) => `chrome-extension://fake-id/${p}`) },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('storing the repeat rule', () => {
  it('snooze stores repeat on the item', async () => {
    await snooze({ url: URL_A, id: 7 }, NOW + 60_000, null, WEEKDAYS);
    const [saved] = Object.values(stored().items);
    expect(saved.repeat).toEqual(WEEKDAYS);
  });

  it('snooze stores no repeat key when none is given', async () => {
    await snooze({ url: URL_A, id: 7 }, NOW + 60_000);
    const [saved] = Object.values(stored().items);
    expect(saved).not.toHaveProperty('repeat');
  });

  it('snooze rejects an invalid repeat before saving', async () => {
    const bad = { days: [], minute: 0 } as Repeat;
    await expect(snooze({ url: URL_A, id: 7 }, NOW + 60_000, null, bad)).rejects.toThrow();
    expect(chrome.tabs.remove).not.toHaveBeenCalled();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it('import keeps a valid repeat, drops a malformed one and leaves old items one-shot', async () => {
    const file = {
      version: 2,
      items: {
        a: item('a', NOW + 1000, { repeat: WEEKDAYS }),
        b: item('b', NOW + 1000, { repeat: { days: [9], minute: 0 } }),
        c: item('c', NOW + 1000),
      },
      schedule: { [NOW + 1000]: ['a', 'b', 'c'] },
    };
    await expect(importTabs(file)).resolves.toMatchObject({ success: true, addedCount: 3 });
    const { items } = stored();
    expect(items.a.repeat).toEqual(WEEKDAYS);
    expect(items.b).toBeDefined();
    expect(items.b).not.toHaveProperty('repeat');
    expect(items.c).not.toHaveProperty('repeat');
  });

  it('export returns the stored repeat', async () => {
    setItems(item('a', NOW + 1000, { repeat: WEEKDAYS }));
    expect((await getExportData()).items.a.repeat).toEqual(WEEKDAYS);
  });

  it('Undo (reinsert) keeps repeat', async () => {
    setItems();
    await reinsertSnoozedItems([item('a', NOW + 1000, { repeat: WEEKDAYS })]);
    expect(stored().items.a.repeat).toEqual(WEEKDAYS);
  });

  it('a stored item with a malformed repeat is repaired to a one-shot, with the recovery notice', async () => {
    setItems(item('a', NOW + 1000, { repeat: { days: [], minute: 0 } }));
    const data = await getSnoozedTabsV2();
    expect(data.items.a).toEqual(item('a', NOW + 1000));
    expect(stored().items.a).not.toHaveProperty('repeat');
    expect(chrome.storage.session.set).toHaveBeenCalledWith({ pendingRecoveryNotification: 1 });
  });
});
