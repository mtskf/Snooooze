import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { fromZonedTime } from 'date-fns-tz';
import {
  snooze,
  importTabs,
  getExportData,
  reinsertSnoozedItems,
  getSnoozedTabsV2,
  popCheck,
  restoreWindowGroup,
  stopRepeating,
  removeSnoozedTabWrapper,
} from './snoozeLogic';
import type { Repeat, SnoozedItemV2, StorageV2 } from '../types';
import { OTHER_TZ } from '../test/timezones';
import { nextOccurrence } from '../utils/timeUtils';
import { validateSnoozedTabsV2 } from '../utils/validation';

vi.mock('../utils/timeUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/timeUtils')>();
  return { ...actual, nextOccurrence: vi.fn(actual.nextOccurrence) };
});

// Wall time in the settings zone. No DST change near these January 2024 dates in any
// OTHER_TZ candidate, so date-fns-tz gives the exact instant. 2024-01-15 is a Monday.
const at = (wall: string) => fromZonedTime(wall, OTHER_TZ).getTime();
const NOW = at('2024-01-15T10:00');
const DAY = 86_400_000;
const URL_A = 'https://example.com/a';
const URL_B = 'https://example.com/b';
const URL_C = 'https://example.com/c';
const WEEKDAYS: Repeat = { days: [1, 2, 3, 4, 5], minute: 540 };
const DAILY: Repeat = { days: [0, 1, 2, 3, 4, 5, 6], minute: 540 };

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

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

describe('restoring a repeating item', () => {
  it('popCheck reopens a repeating item and keeps it at its next occurrence', async () => {
    setItems(item('a', NOW - 1000, { repeat: DAILY }));

    await popCheck();

    expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(stored().items.a.popTime).toBe(nextOccurrence(DAILY, NOW, OTHER_TZ));
    expect(stored().items.a.popTime).toBe(at('2024-01-16T09:00'));
    expect(stored().items.a.repeat).toEqual(DAILY);
    expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
  });

  it('restores an overdue repeating item once', async () => {
    setItems(item('a', NOW - 3 * DAY, { repeat: DAILY }));

    await popCheck();

    expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(stored().items.a.popTime).toBe(at('2024-01-16T09:00'));
  });

  it('a failed repeating restore keeps repeat and later success uses repeat.minute', async () => {
    setItems(item('a', NOW - 1000, { repeat: WEEKDAYS }));
    (chrome.tabs.create as Mock).mockRejectedValue(new Error('fail'));

    const failing = popCheck();
    await vi.runAllTimersAsync();
    await failing;

    const retryAt = stored().items.a.popTime;
    expect(retryAt).toBeGreaterThan(NOW + 4 * 60_000);
    expect(retryAt).toBeLessThan(NOW + 6 * 60_000);
    expect(stored().items.a.repeat).toEqual(WEEKDAYS);

    (chrome.tabs.create as Mock).mockResolvedValue({});
    vi.setSystemTime(retryAt + 1000);
    await popCheck();

    // Tuesday at 9:00, not 9:05 or 10:05
    expect(stored().items.a.popTime).toBe(at('2024-01-16T09:00'));
  });

  it('repeating window group reopens together and stays grouped', async () => {
    setItems(
      item('a', NOW - 1000, { groupId: 'g', repeat: DAILY }),
      item('b', NOW - 1000, { url: URL_B, groupId: 'g', repeat: DAILY }),
      item('c', NOW - 1000, { url: URL_C, groupId: 'g', repeat: DAILY }),
    );
    (chrome.windows.create as Mock).mockResolvedValue({ id: 5, tabs: [{}, {}, {}] });

    await popCheck();

    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
    const next = at('2024-01-16T09:00');
    expect(Object.values(stored().items).map(i => [i.popTime, i.groupId])).toEqual([[next, 'g'], [next, 'g'], [next, 'g']]);
    // Members with the same rule stay in one bucket
    expect(stored().schedule).toEqual({ [next]: ['a', 'b', 'c'] });
  });

  it('a failure computing the next occurrence removes that item and still cleans up the rest', async () => {
    setItems(item('a', NOW - 1000, { repeat: DAILY }), item('b', NOW - 1000, { url: URL_B, repeat: DAILY }));
    (nextOccurrence as Mock).mockImplementationOnce(() => { throw new Error('boom'); });

    await popCheck();

    expect(chrome.tabs.create).toHaveBeenCalledTimes(2);
    expect(Object.keys(stored().items)).toEqual(['b']);
    expect(stored().items.b.popTime).toBe(at('2024-01-16T09:00'));
    expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
  });

  it('a repeat stopped while the restore runs is not rescheduled, and a deleted item is not recreated', async () => {
    setItems(item('a', NOW - 1000, { repeat: DAILY }), item('b', NOW - 1000, { url: URL_B, repeat: DAILY }));
    const opening = deferred<object>();
    (chrome.tabs.create as Mock).mockImplementationOnce(() => opening.promise);

    const pop = popCheck();
    await vi.waitFor(() => expect(chrome.tabs.create).toHaveBeenCalledTimes(1));
    await stopRepeating(['a']);
    await removeSnoozedTabWrapper(item('b', NOW - 1000));
    opening.resolve({});
    await pop;

    expect(chrome.tabs.create).toHaveBeenCalledTimes(2);
    expect(stored().items).toEqual({});
    expect(stored().schedule).toEqual({});
  });
});

describe('manual group restore', () => {
  beforeEach(() => {
    (chrome.windows.create as Mock).mockImplementation(async ({ url }: { url: string[] }) => ({ id: 5, tabs: url.map(() => ({})) }));
  });

  it('reschedules a repeating group instead of deleting it', async () => {
    setItems(item('a', NOW - 1000, { groupId: 'g', repeat: DAILY }), item('b', NOW - 1000, { url: URL_B, groupId: 'g', repeat: DAILY }));

    await restoreWindowGroup('g', NOW - 1000);

    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
    expect(stored().schedule).toEqual({ [at('2024-01-16T09:00')]: ['a', 'b'] });
  });

  it('early manual Restore keeps the series on or after the chosen date', async () => {
    const chosen = at('2024-01-25T09:00');
    setItems(item('a', chosen, { groupId: 'g', repeat: DAILY }));

    await restoreWindowGroup('g', chosen);

    expect(stored().items.a.popTime).toBe(at('2024-01-26T09:00'));
  });

  it('manual restore queued behind the alarm opens nothing', async () => {
    const old = NOW - 1000;
    setItems(item('a', old, { groupId: 'g', repeat: DAILY }), item('b', old, { url: URL_B, groupId: 'g', repeat: DAILY }));
    const opening = deferred<object>();
    (chrome.windows.create as Mock).mockImplementationOnce(() => opening.promise);

    const pop = popCheck();
    await vi.waitFor(() => expect(chrome.windows.create).toHaveBeenCalledTimes(1));
    const manual = restoreWindowGroup('g', old);
    opening.resolve({ id: 5, tabs: [{}, {}] });
    await pop;
    await manual;

    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
    const next = at('2024-01-16T09:00');
    expect(stored().items.a.popTime).toBe(next);

    // The page now shows the new occurrence, so a click on it opens the group again
    await restoreWindowGroup('g', next);
    expect(chrome.windows.create).toHaveBeenCalledTimes(2);
  });

  it('restoring a mixed group opens one window, removes the one-shot and reschedules the repeating member', async () => {
    setItems(item('a', NOW - 1000, { groupId: 'g', repeat: DAILY }), item('b', NOW - 1000, { url: URL_B, groupId: 'g' }));

    await restoreWindowGroup('g', NOW - 1000);

    expect(chrome.windows.create).toHaveBeenCalledTimes(1);
    expect(chrome.windows.create).toHaveBeenCalledWith(expect.objectContaining({ url: [URL_A, URL_B] }));
    expect(Object.keys(stored().items)).toEqual(['a']);
    expect(stored().schedule).toEqual({ [at('2024-01-16T09:00')]: ['a'] });
    expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
  });

  it('opens every member of a group with two times', async () => {
    const nine = at('2024-01-16T09:00');
    setItems(item('a', nine, { groupId: 'g' }), item('b', nine + 3_600_000, { url: URL_B, groupId: 'g' }));

    await restoreWindowGroup('g', nine);

    expect(chrome.windows.create).toHaveBeenCalledWith(expect.objectContaining({ url: [URL_A, URL_B] }));
    expect(stored().items).toEqual({});
  });
});

describe('stopRepeating', () => {
  it('removes repeat and keeps popTime, ignoring unknown ids', async () => {
    setItems(item('a', NOW + 1000, { repeat: DAILY }), item('b', NOW + 2000, { repeat: WEEKDAYS }));

    await stopRepeating(['a', 'missing']);

    expect(stored().items.a).toEqual(item('a', NOW + 1000));
    expect(stored().items.b.repeat).toEqual(WEEKDAYS);
    expect(stored().items).not.toHaveProperty('missing');
    expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
  });

  it('stops several repeating items at once and leaves an unselected one repeating', async () => {
    setItems(
      item('a', NOW + 1000, { repeat: DAILY }),
      item('b', NOW + 2000, { url: URL_B, repeat: WEEKDAYS }),
      item('c', NOW + 3000, { url: URL_C, repeat: DAILY }),
    );

    await stopRepeating(['a', 'b']);

    const { items, schedule } = stored();
    expect(items.a).toEqual(item('a', NOW + 1000));
    expect(items.b).toEqual(item('b', NOW + 2000, { url: URL_B }));
    expect(items.c.repeat).toEqual(DAILY);
    expect(schedule).toEqual({ [NOW + 1000]: ['a'], [NOW + 2000]: ['b'], [NOW + 3000]: ['c'] });
    expect(validateSnoozedTabsV2(stored()).valid).toBe(true);
  });

  it('rejects when the write fails', async () => {
    setItems(item('a', NOW + 1000, { repeat: DAILY }));
    (chrome.storage.local.set as Mock).mockRejectedValue(new Error('quota'));

    await expect(stopRepeating(['a'])).rejects.toThrow('quota');
  });
});
