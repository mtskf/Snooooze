import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { removeSnoozedTabWrapper, popCheck, initStorage, restoreWindowGroup } from './snoozeLogic';
import type { SnoozedItemV2 } from '../types';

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

  it('manual group restore opens nothing from an unsaved whole-backup recovery', async () => {
    const items: Record<string, SnoozedItemV2> = {};
    for (let i = 1; i <= N; i++) items[uuid(i)] = { ...item(i, NOW + i * 3600000), ...(i <= 2 ? { groupId: 'g1' } : {}) };
    const schedule: Record<string, string[]> = {};
    for (const id of Object.keys(items)) (schedule[String(items[id].popTime)] ??= []).push(id);
    store = {
      snoooze_v2: { version: 2, items: 'broken', schedule: {} },
      snoozedTabs_backup_1625000000000: { version: 2, items, schedule },
    };
    limit = bytes(store) + 50;
    (chrome.windows.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 2, tabs: [{}, {}] });

    await restoreWindowGroup('g1');
    await restoreWindowGroup('g1');

    // As on main, which reads unusable items as empty
    expect(chrome.windows.create).not.toHaveBeenCalled();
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

    await initStorage().catch(() => { /* its own write can fail at quota */ });
    for (let n = 0; n < 2; n++) {
      const p = popCheck();
      await vi.advanceTimersByTimeAsync(1000);
      await p;
    }

    expect(storedItemCount()).toBe(N);
    expect(sessionSets).toContainEqual({ pendingRecoveryNotification: expect.any(Number) });
  });
});
