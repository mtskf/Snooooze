import { describe, test, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import {
  checkStorageSize,
  getSnoozedTabsV2,
  initStorage,
  snooze,
  popCheck,
  removeSnoozedTabWrapper,
  removeWindowGroup,
  getSettings,
  setSettings,
  resetShortcuts,
  restoreShortcuts,
  importTabs,
  MAX_IMPORT_ITEMS,
  getExportData,
} from './snoozeLogic';
import type { SnoozedItemV2 } from '../types';
import { NOTIFICATION_ICON_URL } from '../utils/constants';

// Chrome resolves a relative iconUrl against the service worker's URL
// (assets/background.js), so notifications must get the absolute getURL result.
const EXPECTED_ICON_URL = `chrome-extension://fake-id/${NOTIFICATION_ICON_URL}`;

// Type for V2 storage data in tests (version is optional for flexibility)
interface TestStorageV2 {
  version?: number;
  items: Record<string, SnoozedItemV2>;
  schedule: Record<string, string[]>;
}

vi.mock('../utils/uuid', async (importOriginal) => {
  const actual = await importOriginal() as { generateUUID: () => string };
  return {
    ...actual,
    generateUUID: vi.fn(actual.generateUUID),
  };
});

import { generateUUID } from '../utils/uuid';

// Mocks
const chromeMock = {
  storage: {
    local: {
      get: vi.fn(),
      set: vi.fn(),
      remove: vi.fn(),
      getBytesInUse: vi.fn().mockResolvedValue(100),
    },
    session: {
      set: vi.fn(),
    },
  },
  tabs: {
    remove: vi.fn(),
    create: vi.fn(),
  },
  windows: {
    create: vi.fn(),
    getLastFocused: vi.fn(),
    remove: vi.fn(),
  },
  notifications: {
      create: vi.fn()
  },
  runtime: {
      getURL: vi.fn((path: string) => `chrome-extension://fake-id/${path}`)
  },
  action: {
      setBadgeText: vi.fn(),
      setBadgeBackgroundColor: vi.fn()
  }
};


// Helpers
const MOCK_TIME = 1625097600000;
const TAB_URL = 'https://example.com';
const TAB_TITLE = 'Example';

const createV2Data = (items: Record<string, SnoozedItemV2> = {}, schedule: Record<string, string[]> = {}): { snoooze_v2: TestStorageV2 } => ({
  snoooze_v2: { items, schedule }
});

const createItem = (id: string, popTime: number, overrides: Partial<SnoozedItemV2> = {}): SnoozedItemV2 => ({
  id,
  url: TAB_URL,
  title: TAB_TITLE,
  creationTime: MOCK_TIME - 3600000,
  popTime,
  ...overrides
});

describe('snoozeLogic.js (V2)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(MOCK_TIME);

        // Setup globals
        vi.stubGlobal('chrome', chromeMock);
        vi.stubGlobal('navigator', { onLine: true });

        // Default empty storage
        chromeMock.storage.local.get.mockResolvedValue(createV2Data());
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    test('initStorage - fresh install initializes empty V2', async () => {
        chromeMock.storage.local.get.mockResolvedValue({});
        await initStorage();
        expect(chromeMock.storage.local.set).toHaveBeenCalledWith(
            expect.objectContaining({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            })
        );
        expect(chromeMock.storage.session.set).not.toHaveBeenCalled();
    });

    test('initStorage - migration from legacy', async () => {
        const legacy = {
            snoozedTabs: {
                [MOCK_TIME]: [{ url: TAB_URL, creationTime: 123, index: 0 }],
                tabCount: 1
            }
        };
        chromeMock.storage.local.get.mockResolvedValue(legacy);

        await initStorage();

        // Should save V2
        expect(chromeMock.storage.local.set).toHaveBeenCalledWith(
            expect.objectContaining({
                snoooze_v2: expect.objectContaining({
                    items: expect.any(Object),
                    schedule: expect.any(Object)
                })
            })
        );
        // The legacy data is not archived anywhere
        expect(chromeMock.storage.local.set).not.toHaveBeenCalledWith(
            expect.objectContaining({ snoozedTabs_legacy_backup: expect.anything() })
        );
        expect(chromeMock.storage.session.set).not.toHaveBeenCalled();
    });

    test('initStorage - migration resolves duplicate tab ids', async () => {
        const legacy = {
            snoozedTabs: {
                [MOCK_TIME]: [
                    { id: 'dup-id', url: TAB_URL, creationTime: 123, index: 0 },
                    { id: 'dup-id', url: 'https://example.com/2', creationTime: 124, index: 1 }
                ],
                tabCount: 2
            }
        };
        chromeMock.storage.local.get.mockResolvedValue(legacy);

        const originalImpl = (generateUUID as Mock).getMockImplementation() ?? (() => crypto.randomUUID());
        (generateUUID as Mock).mockImplementation(() => 'new-id');

        await initStorage();

        const mockCalls = chromeMock.storage.local.set.mock.calls as Array<[Record<string, unknown>]>;
        const v2Call = mockCalls.find((call) => call[0].snoooze_v2);
        expect(v2Call).toBeTruthy();

        const { items, schedule } = v2Call![0].snoooze_v2 as TestStorageV2;
        expect(Object.keys(items)).toHaveLength(2);
        expect(Object.keys(items)).toEqual(expect.arrayContaining(['dup-id', 'new-id']));
        expect(schedule[MOCK_TIME]).toEqual(expect.arrayContaining(['dup-id', 'new-id']));

        (generateUUID as Mock).mockImplementation(originalImpl);
    });

    test('snooze - saves to V2 items and schedule w/ ID', async () => {
        const popTime = MOCK_TIME + 3600000;
        const tab = { url: TAB_URL, title: TAB_TITLE, index: 0, id: 99 };

        await snooze(tab, popTime);

        expect(chromeMock.storage.local.set).toHaveBeenCalled();
        const callArg = chromeMock.storage.local.set.mock.calls[0][0] as { snoooze_v2: TestStorageV2 };
        expect(callArg.snoooze_v2).toBeDefined();

        const ids = Object.keys(callArg.snoooze_v2.items);
        expect(ids.length).toBe(1);
        expect(callArg.snoooze_v2.schedule[popTime]).toContain(ids[0]);
    });

    test('popCheck - restores valid tabs from V2', async () => {
        const popTime = MOCK_TIME - 1000; // Past
        const id = 'tab-1';
        const item = createItem(id, popTime);

        chromeMock.storage.local.get.mockResolvedValue(createV2Data(
            { [id]: item },
            { [popTime]: [id] }
        ));

        chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });

        await popCheck();

        expect(chromeMock.tabs.create).toHaveBeenCalledWith(
            expect.objectContaining({ url: TAB_URL, windowId: 999 })
        );

        // Verify cleanup
        expect(chromeMock.storage.local.set).toHaveBeenCalled();
        const lastCall = chromeMock.storage.local.set.mock.lastCall;
        expect(lastCall).toBeDefined();
        const verifyCall = lastCall![0] as { snoooze_v2: TestStorageV2 };
        expect(verifyCall.snoooze_v2.items[id]).toBeUndefined();
    });

    test('popCheck - opens nothing at or before popTime', async () => {
        // The alarm restores only items strictly past their popTime
        const items = { now: createItem('now', MOCK_TIME), later: createItem('later', MOCK_TIME + 1000) };
        chromeMock.storage.local.get.mockResolvedValue(createV2Data(
            items,
            { [MOCK_TIME]: ['now'], [MOCK_TIME + 1000]: ['later'] }
        ));
        chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });

        await popCheck();

        expect(chromeMock.tabs.create).not.toHaveBeenCalled();
        expect(chromeMock.windows.create).not.toHaveBeenCalled();
    });

    test('popCheck - returns early when offline', async () => {
        vi.stubGlobal('navigator', { onLine: false });

        const result = await popCheck();

        expect(result).toBe(0);
        expect(chromeMock.storage.local.get).not.toHaveBeenCalled();
    });

    test('removeSnoozedTabWrapper - removes from V2 by ID', async () => {
        const popTime = MOCK_TIME + 10000;
        const id = 'tab-rem';
        const item = createItem(id, popTime);

        chromeMock.storage.local.get.mockResolvedValue(createV2Data(
            { [id]: item },
            { [popTime]: [id] }
        ));

        // Test with minimal data - full item exists in storage
        await removeSnoozedTabWrapper({ id: id } as unknown as SnoozedItemV2);

        expect(chromeMock.storage.local.set).toHaveBeenCalled();
        const lastCall = chromeMock.storage.local.set.mock.lastCall;
        expect(lastCall).toBeDefined();
        const setCall = lastCall![0] as { snoooze_v2: TestStorageV2 };
        expect(setCall.snoooze_v2.items[id]).toBeUndefined();
    });

    test('RESTRICTED_PROTOCOLS prevent saving', async () => {
        const popTime = MOCK_TIME + 1000;
        const tab = { url: 'chrome://settings', title: 'Settings', id: 1 };

        await snooze(tab, popTime);

        // Should NOT save
        expect(chrome.storage.local.set).not.toHaveBeenCalled();
        // Should NOT close info tab
        expect(chrome.tabs.remove).not.toHaveBeenCalled();
    });

    // Keeping Storage Size Check tests as is (uses mocked getBytesInUse)
    describe('checkStorageSize', () => {
        const STORAGE_LIMIT = 10 * 1024 * 1024;
        const WARNING_THRESHOLD = 0.8 * STORAGE_LIMIT;

        test('should warn when threshold exceeded', async () => {
             chromeMock.storage.local.getBytesInUse.mockResolvedValue(WARNING_THRESHOLD + 100);
             chromeMock.storage.local.get.mockResolvedValue({}); // active: false

             await checkStorageSize();

             expect(chrome.notifications.create).toHaveBeenCalledWith(
                 'storage-warning',
                 expect.objectContaining({ iconUrl: EXPECTED_ICON_URL })
             );
        });

        // SPEC Storage Warning: on above 80%, off only below 70%, at most one notification a day
        test.each([
            ['stays on between 70% and 80%', { sizeWarningActive: true }, 7.5 * 1024 * 1024, undefined],
            ['turns off below 70%', { sizeWarningActive: true }, 6 * 1024 * 1024, { sizeWarningActive: false }],
            ['turns on above 80% without notifying again within 24 hours',
                { sizeWarningActive: false, lastSizeWarningAt: MOCK_TIME - 3600000 }, WARNING_THRESHOLD + 100, { sizeWarningActive: true }],
        ])('%s', async (_label, stored, bytesUsed, expectedWrite) => {
            chromeMock.storage.local.getBytesInUse.mockResolvedValue(bytesUsed);
            chromeMock.storage.local.get.mockResolvedValue(stored);

            await checkStorageSize();

            expect(chromeMock.storage.local.set.mock.calls).toEqual(expectedWrite ? [[expectedWrite]] : []);
            expect(chrome.notifications.create).not.toHaveBeenCalled();
        });
    });

    describe('getSettings (V2)', () => {
        test('merges default settings with saved settings', async () => {
            // Mock saved settings having one key but missing others
            chromeMock.storage.local.get.mockResolvedValue({
                settings: { 'start-day': '9:00 AM' }
            });

            // Mock Intl for timezone
            vi.stubGlobal('Intl', {
                DateTimeFormat: () => ({
                    resolvedOptions: () => ({ timeZone: 'Mock/Zone' })
                })
            });

            const settings = await getSettings();

            // Existing key preserved
            expect(settings['start-day']).toBe('9:00 AM');
            // Missing key filled from defaults (assuming 'end-day' is in DEFAULT_SETTINGS)
            expect(settings['end-day']).toBe('5:00 PM');
            // Timezone injected
            expect(settings.timezone).toBe('Mock/Zone');


        });

        test('returns full defaults if settings is undefined', async () => {
            chromeMock.storage.local.get.mockResolvedValue({});

             // Mock Intl for timezone
            vi.stubGlobal('Intl', {
                DateTimeFormat: () => ({
                    resolvedOptions: () => ({ timeZone: 'Mock/Zone' })
                })
            });

            const settings = await getSettings();

            expect(settings['start-day']).toBe('8:00 AM'); // Default
            expect(settings.timezone).toBe('Mock/Zone');


        });
    });

    describe('resetShortcuts and restoreShortcuts', () => {
        // Storage that returns what was last written
        let saved: Record<string, unknown>;
        const stored = () => saved.settings as Record<string, unknown>;
        beforeEach(() => {
            chromeMock.storage.local.get.mockImplementation(async () => saved);
            chromeMock.storage.local.set.mockImplementation(async (v: Record<string, unknown>) => { saved = { ...saved, ...v }; });
        });

        test('reset removes the field and keeps the other settings', async () => {
            saved = { settings: { appearance: 'vivid', shortcuts: { tomorrow: ['Y'], legacy: ['Q'] } } };

            await resetShortcuts();

            expect(stored()).toEqual({ appearance: 'vivid' });
        });

        test('restore puts the exact original field back, extra keys included', async () => {
            const field = { tomorrow: ['Y'], legacy: ['Q'] };
            saved = { settings: { appearance: 'vivid', shortcuts: field } };

            await restoreShortcuts((await resetShortcuts())!);

            expect(stored()).toEqual({ appearance: 'vivid', shortcuts: field });
        });

        test('with no stored field, reset writes nothing and offers no Undo', async () => {
            saved = { settings: { appearance: 'vivid' } };

            await expect(resetShortcuts()).resolves.toBeNull();

            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });

        test('restore refuses, writing nothing, after a shortcut was written since the reset', async () => {
            saved = { settings: { shortcuts: { tomorrow: ['Y'] } } };
            const token = (await resetShortcuts())!;
            await setSettings({ shortcuts: { tomorrow: ['T'] } });
            chromeMock.storage.local.set.mockClear();

            await expect(restoreShortcuts(token)).rejects.toThrow('Shortcuts changed since the reset');
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });

        test('an older Undo is refused after another page edited and reset again', async () => {
            saved = { settings: { shortcuts: { tomorrow: ['Y'] } } };
            const tokenA = (await resetShortcuts())!;
            await setSettings({ shortcuts: { tomorrow: ['X'] } });
            const tokenB = (await resetShortcuts())!;
            chromeMock.storage.local.set.mockClear();

            await expect(restoreShortcuts(tokenA)).rejects.toThrow('Shortcuts changed since the reset');
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();

            await restoreShortcuts(tokenB);
            expect(stored().shortcuts).toEqual({ tomorrow: ['X'] });
        });

        test('a second reset with nothing between keeps the first Undo working', async () => {
            const field = { tomorrow: ['Y'] };
            saved = { settings: { shortcuts: field } };
            const first = (await resetShortcuts())!;
            chromeMock.storage.local.set.mockClear();
            const second = await resetShortcuts();

            expect(second).toBe(first);
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
            await restoreShortcuts(first);
            expect(stored().shortcuts).toEqual(field);
        });

        test('a second reset after an edit invalidates the first Undo', async () => {
            saved = { settings: { shortcuts: { tomorrow: ['Y'] } } };
            const first = (await resetShortcuts())!;
            await setSettings({ shortcuts: { tomorrow: ['X'] } });
            await resetShortcuts();
            chromeMock.storage.local.set.mockClear();

            await expect(restoreShortcuts(first)).rejects.toThrow('Shortcuts changed since the reset');
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });

        test('a failed read writes nothing and keeps the Undo valid', async () => {
            saved = { settings: { shortcuts: { tomorrow: ['Y'] } } };
            const token = (await resetShortcuts())!;
            chromeMock.storage.local.get.mockRejectedValueOnce(new Error('read failed'));

            await expect(restoreShortcuts(token)).rejects.toThrow('read failed');
            expect(stored()).toEqual({});

            await restoreShortcuts(token);
            expect(stored()).toEqual({ shortcuts: { tomorrow: ['Y'] } });
        });

        test('a failed read in reset writes nothing', async () => {
            chromeMock.storage.local.get.mockRejectedValue(new Error('read failed'));

            await expect(resetShortcuts()).rejects.toThrow('read failed');
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });
    });

    describe('setSettings', () => {
        const stored = {
            'start-day': '9:00 AM',
            'end-day': '6:00 PM',
            'week-begin': 1,
            'weekend-begin': 6,
            shortcuts: { tomorrow: ['X'] },
        };

        test('a one-field change keeps every other stored setting', async () => {
            // The options page sends only the changed field, e.g. after its settings load failed
            chromeMock.storage.local.get.mockResolvedValue({ settings: stored });

            await setSettings({ appearance: 'vivid' });

            expect(chromeMock.storage.local.set).toHaveBeenCalledWith({
                settings: { ...stored, appearance: 'vivid' },
            });
        });

        test('a one-shortcut change keeps the other stored shortcuts', async () => {
            chromeMock.storage.local.get.mockResolvedValue({ settings: { ...stored, shortcuts: { tomorrow: ['X'], 'in-a-week': ['Y'] } } });

            await setSettings({ shortcuts: { tomorrow: ['Z'] } });

            expect(chromeMock.storage.local.set).toHaveBeenCalledWith({
                settings: { ...stored, shortcuts: { tomorrow: ['Z'], 'in-a-week': ['Y'] } },
            });
        });

        test('two changes sent at once both survive', async () => {
            // Storage that returns what was last written, so an unqueued second read would miss the first write
            let saved: Record<string, unknown> = { settings: stored };
            chromeMock.storage.local.get.mockImplementation(async () => saved);
            chromeMock.storage.local.set.mockImplementation(async (v: Record<string, unknown>) => { saved = { ...saved, ...v }; });

            await Promise.all([setSettings({ appearance: 'vivid' }), setSettings({ 'start-day': '7:00 AM' })]);

            expect(saved.settings).toEqual({ ...stored, appearance: 'vivid', 'start-day': '7:00 AM' });
        });

        test('a failed read writes nothing', async () => {
            chromeMock.storage.local.get.mockRejectedValue(new Error('read failed'));

            await expect(setSettings({ appearance: 'vivid' })).rejects.toThrow('read failed');
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });

        test('rejects an invalid field and writes nothing', async () => {
            chromeMock.storage.local.get.mockResolvedValue({ settings: stored });

            await expect(setSettings({ 'start-day': '25:00' })).rejects.toThrow(/start-day/);
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });
    });

    describe('getSnoozedTabsV2 validation', () => {
        test('sanitizes invalid schedule references and persists', async () => {
            const popTime = MOCK_TIME - 1000;
            const id = 'tab-1';
            const item = createItem(id, popTime);
            const invalidV2 = {
                snoooze_v2: {
                    items: { [id]: item },
                    schedule: { [popTime]: [id, 'missing-id'] }
                }
            };
            chromeMock.storage.local.get.mockResolvedValue(invalidV2);

            const result = await getSnoozedTabsV2();

            expect(chromeMock.storage.local.set).toHaveBeenCalledWith(
                expect.objectContaining({
                    snoooze_v2: expect.objectContaining({
                        items: { [id]: item },
                        schedule: { [popTime]: [id] }
                    })
                })
            );
            expect(result.items[id]).toBeDefined();
            expect(result.schedule[popTime]).toEqual([id]);
        });

        test('should add version field when sanitizing invalid data', async () => {
            const popTime = MOCK_TIME + 1000;
            const id = 'uuid-1';
            const item = createItem(id, popTime);
            // Mock corrupted V2 data (valid items but missing version)
            const corruptedData = {
                snoooze_v2: {
                    items: { [id]: item },
                    schedule: { [popTime]: [id, 'missing-id'] } // Invalid: has orphaned reference
                    // No version field
                }
            };

            chromeMock.storage.local.get.mockResolvedValue(corruptedData);

            await getSnoozedTabsV2();

            // Check that set was called with version: 2
            expect(chromeMock.storage.local.set).toHaveBeenCalledWith({
                snoooze_v2: expect.objectContaining({
                    version: 2,
                    items: expect.any(Object),
                    schedule: expect.any(Object)
                })
            });
        });
    });

    describe('getStorageV2 defensive handling', () => {
        test('getSnoozedTabsV2 handles missing items property', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { schedule: { '123456': ['id-1'] } }
            });

            const result = await getSnoozedTabsV2();

            expect(result).toEqual({ version: 2, items: {}, schedule: {} });
        });

        test('getSnoozedTabsV2 handles missing schedule property', async () => {
            const popTime = MOCK_TIME + 1000;
            const id = 'tab-1';
            const item = createItem(id, popTime);
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { items: { [id]: item } }
            });

            const result = await getSnoozedTabsV2();

            // Items are preserved and the schedule is rebuilt from their popTime
            expect(result).toEqual({ version: 2, items: { [id]: item }, schedule: { [popTime]: [id] } });
        });

        test('getSnoozedTabsV2 handles both items and schedule missing', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: {}
            });

            const result = await getSnoozedTabsV2();

            expect(result).toEqual({ version: 2, items: {}, schedule: {} });
        });

        test('getSnoozedTabsV2 handles null items', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { items: null, schedule: {} }
            });

            const result = await getSnoozedTabsV2();

            expect(result).toEqual({ version: 2, items: {}, schedule: {} });
        });

        test('getSnoozedTabsV2 handles null schedule', async () => {
            const popTime = MOCK_TIME + 1000;
            const id = 'tab-1';
            const item = createItem(id, popTime);
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { items: { [id]: item }, schedule: null }
            });

            const result = await getSnoozedTabsV2();

            // Items are preserved and the schedule is rebuilt from their popTime
            expect(result).toEqual({ version: 2, items: { [id]: item }, schedule: { [popTime]: [id] } });
        });

        test('popCheck handles corrupted storage without crashing', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { items: null, schedule: undefined }
            });

            const result = await popCheck();

            expect(result).toEqual({ count: 0 });
        });

        test('getSnoozedTabsV2 handles items as array (invalid)', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { items: ['invalid'], schedule: {} }
            });

            const result = await getSnoozedTabsV2();

            expect(result).toEqual({ version: 2, items: {}, schedule: {} });
        });

        test('getSnoozedTabsV2 handles schedule as array (invalid)', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { items: {}, schedule: ['invalid'] }
            });

            const result = await getSnoozedTabsV2();

            expect(result).toEqual({ version: 2, items: {}, schedule: {} });
        });

        test('getSnoozedTabsV2 handles snoooze_v2 as array (invalid)', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: ['invalid']
            });

            const result = await getSnoozedTabsV2();

            expect(result).toEqual({ version: 2, items: {}, schedule: {} });
        });
    });

    describe('restoreTabs retry logic', () => {
        const RETRY_DELAY_MS = 200;
        const MAX_RETRIES = 3;
        const RESCHEDULE_DELAY_MS = 5 * 60 * 1000; // 5 minutes

        // Helper to run popCheck with timer advancement
        async function runPopCheckWithTimers(totalDelayMs = RETRY_DELAY_MS * MAX_RETRIES) {
            const popCheckPromise = popCheck();
            // Advance time in small increments to allow async operations to interleave
            for (let elapsed = 0; elapsed < totalDelayMs; elapsed += 50) {
                await vi.advanceTimersByTimeAsync(50);
            }
            await vi.runAllTimersAsync();
            return popCheckPromise;
        }

        test('should retry tab creation up to 3 times on failure', async () => {
            const popTime = MOCK_TIME - 1000;
            const id = 'retry-tab';
            const item = createItem(id, popTime);

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                { [id]: item },
                { [popTime]: [id] }
            ));

            chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });
            // Fail twice, succeed on third attempt
            chromeMock.tabs.create
                .mockRejectedValueOnce(new Error('Tab creation failed'))
                .mockRejectedValueOnce(new Error('Tab creation failed'))
                .mockResolvedValueOnce({ id: 1 });

            await runPopCheckWithTimers();

            // Should have been called 3 times total
            expect(chromeMock.tabs.create).toHaveBeenCalledTimes(3);
        });

        test('should wait 200ms between retries', async () => {
            const popTime = MOCK_TIME - 1000;
            const id = 'retry-delay-tab';
            const item = createItem(id, popTime);

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                { [id]: item },
                { [popTime]: [id] }
            ));

            chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });
            chromeMock.tabs.create
                .mockRejectedValueOnce(new Error('Failed'))
                .mockResolvedValueOnce({ id: 1 });

            await runPopCheckWithTimers(RETRY_DELAY_MS * 2);

            expect(chromeMock.tabs.create).toHaveBeenCalledTimes(2);
        });

        test('should remove tab from storage after successful retry', async () => {
            const popTime = MOCK_TIME - 1000;
            const id = 'retry-success-tab';
            const item = createItem(id, popTime);

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                { [id]: item },
                { [popTime]: [id] }
            ));

            chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });
            chromeMock.tabs.create
                .mockRejectedValueOnce(new Error('Failed'))
                .mockResolvedValueOnce({ id: 1 });

            await runPopCheckWithTimers(RETRY_DELAY_MS * 2);

            // Find the call that saved snoooze_v2
            const mockCalls1 = chromeMock.storage.local.set.mock.calls as Array<[Record<string, unknown>]>;
            const v2SetCall = mockCalls1.find((call) => call[0].snoooze_v2);
            expect(v2SetCall).toBeDefined();
            expect((v2SetCall![0].snoooze_v2 as TestStorageV2).items[id]).toBeUndefined();
            expect((v2SetCall![0].snoooze_v2 as TestStorageV2).schedule[popTime]).toBeUndefined();
        });

        test('should reschedule tab to future time after all retries fail', async () => {
            const popTime = MOCK_TIME - 1000;
            const id = 'all-retries-fail-tab';
            const item = createItem(id, popTime);

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                { [id]: item },
                { [popTime]: [id] }
            ));

            chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });
            chromeMock.tabs.create.mockRejectedValue(new Error('Permanent failure'));

            await runPopCheckWithTimers();

            // Find the last call that saved snoooze_v2 (reschedule happens after cleanup)
            const mockCalls = chromeMock.storage.local.set.mock.calls as Array<[Record<string, unknown>]>;
            const v2SetCalls = mockCalls.filter((call) => call[0].snoooze_v2);
            expect(v2SetCalls.length).toBeGreaterThan(0);
            const lastV2Call = v2SetCalls[v2SetCalls.length - 1][0] as { snoooze_v2: TestStorageV2 };

            // Tab should be rescheduled approximately 5 minutes from current time
            // Allow for timer drift during test execution
            expect(lastV2Call.snoooze_v2.items[id]).toBeDefined();
            const actualNewPopTime = lastV2Call.snoooze_v2.items[id].popTime;
            expect(actualNewPopTime).toBeGreaterThanOrEqual(MOCK_TIME + RESCHEDULE_DELAY_MS);
            expect(actualNewPopTime).toBeLessThan(MOCK_TIME + RESCHEDULE_DELAY_MS + 1000);
            expect(lastV2Call.snoooze_v2.schedule[actualNewPopTime]).toContain(id);
            // Old schedule entry should be removed
            expect(lastV2Call.snoooze_v2.schedule[popTime]).toBeUndefined();
        });

        test('should show notification when tabs fail to restore after all retries', async () => {
            const popTime = MOCK_TIME - 1000;
            const id = 'notify-fail-tab';
            const item = createItem(id, popTime);

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                { [id]: item },
                { [popTime]: [id] }
            ));

            chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });
            chromeMock.tabs.create.mockRejectedValue(new Error('Permanent failure'));

            await runPopCheckWithTimers();

            expect(chromeMock.notifications.create).toHaveBeenCalledWith(
                'restore-failed',
                expect.objectContaining({
                    type: 'basic',
                    iconUrl: EXPECTED_ICON_URL,
                    title: expect.stringContaining('restore'),
                    message: expect.any(String)
                })
            );
        });

        test('should store failed tab info for Dialog display', async () => {
            const popTime = MOCK_TIME - 1000;
            const id = 'store-fail-info-tab';
            const item = createItem(id, popTime, { title: 'Failed Tab Title' });

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                { [id]: item },
                { [popTime]: [id] }
            ));

            chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });
            chromeMock.tabs.create.mockRejectedValue(new Error('Permanent failure'));

            await runPopCheckWithTimers();

            // Failed tabs info should be stored in session storage
            expect(chromeMock.storage.session.set).toHaveBeenCalledWith(
                expect.objectContaining({
                    failedRestoreTabs: expect.arrayContaining([
                        expect.objectContaining({ id, title: 'Failed Tab Title' })
                    ])
                })
            );
        });

        test('should retry group window creation on failure', async () => {
            const popTime = MOCK_TIME - 1000;
            const groupId = 'test-group';
            const items = {
                'g1': createItem('g1', popTime, { groupId, index: 0 }),
                'g2': createItem('g2', popTime, { groupId, index: 1 })
            };

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                items,
                { [popTime]: ['g1', 'g2'] }
            ));

            chromeMock.windows.create
                .mockRejectedValueOnce(new Error('Window creation failed'))
                .mockResolvedValueOnce({ id: 100, tabs: [{ id: 1 }, { id: 2 }] });

            await runPopCheckWithTimers(RETRY_DELAY_MS * 2);

            expect(chromeMock.windows.create).toHaveBeenCalledTimes(2);
        });

        test('should cleanup partial window before retry on validation failure', async () => {
            const popTime = MOCK_TIME - 1000;
            const groupId = 'cleanup-group';
            const items = {
                'g1': createItem('g1', popTime, { groupId, index: 0 }),
                'g2': createItem('g2', popTime, { groupId, index: 1 })
            };

            chromeMock.storage.local.get.mockResolvedValue(createV2Data(
                items,
                { [popTime]: ['g1', 'g2'] }
            ));

            // First attempt: partial restore (1 tab instead of 2)
            // Second attempt: success
            chromeMock.windows.create
                .mockResolvedValueOnce({ id: 200, tabs: [{ id: 1 }] }) // Partial - only 1 tab
                .mockResolvedValueOnce({ id: 201, tabs: [{ id: 2 }, { id: 3 }] }); // Success - 2 tabs

            await runPopCheckWithTimers(RETRY_DELAY_MS * 2);

            // Should have closed the partial window before retrying
            expect(chromeMock.windows.remove).toHaveBeenCalledWith(200);
            expect(chromeMock.windows.create).toHaveBeenCalledTimes(2);
        });

        test('should remove restored tabs from storage even when the failure notification rejects', async () => {
            // Regression: a rejected notifications.create used to abort restoreTabs before
            // cleanup, leaving restored tabs in storage to be reopened on every alarm.
            const popTime = MOCK_TIME - 1000;
            const okItem = createItem('ok-tab', popTime, { url: 'https://ok.example.com' });
            const badItem = createItem('bad-tab', popTime, { url: 'https://bad.example.com' });

            // Stateful storage so the reschedule write sees the cleanup write
            let stored = createV2Data(
                { [okItem.id]: okItem, [badItem.id]: badItem },
                { [popTime]: [okItem.id, badItem.id] }
            ).snoooze_v2;
            chromeMock.storage.local.get.mockImplementation(async () => ({ snoooze_v2: structuredClone(stored) }));
            chromeMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
                if (value.snoooze_v2) stored = value.snoooze_v2 as TestStorageV2;
            });

            chromeMock.windows.getLastFocused.mockResolvedValue({ id: 999 });
            chromeMock.tabs.create.mockImplementation(async ({ url }: { url: string }) => {
                if (url === badItem.url) throw new Error('Permanent failure');
                return { id: 1 };
            });
            // Snapshot storage at notification time: cleanup must already have happened
            let storedAtNotify: TestStorageV2 | undefined;
            chromeMock.notifications.create.mockImplementation(async () => {
                storedAtNotify = structuredClone(stored);
                throw new Error('Unable to download all specified images.');
            });

            try {
                await expect(runPopCheckWithTimers()).resolves.toBe(0);

                expect(chromeMock.notifications.create).toHaveBeenCalledWith('restore-failed', expect.anything());
                expect(storedAtNotify!.items[okItem.id]).toBeUndefined();

                expect(stored.items[okItem.id]).toBeUndefined();
                const retryAt = stored.items[badItem.id].popTime;
                expect(retryAt).toBeGreaterThanOrEqual(MOCK_TIME + RESCHEDULE_DELAY_MS);
                expect(retryAt).toBeLessThan(MOCK_TIME + RESCHEDULE_DELAY_MS + 1000);
                expect(stored.schedule[retryAt]).toEqual([badItem.id]);
                expect(stored.schedule[popTime]).toBeUndefined();
            } finally {
                chromeMock.storage.local.set.mockReset();
                chromeMock.tabs.create.mockReset();
                chromeMock.notifications.create.mockReset();
            }
        });

        describe('when no window is open', () => {
            const popTime = MOCK_TIME - 1000;
            const first = createItem('first-tab', popTime, { url: 'https://first.example.com' });
            const second = createItem('second-tab', popTime, { url: 'https://second.example.com' });
            let stored: TestStorageV2;

            beforeEach(() => {
                // Stateful storage so the reschedule write sees the cleanup write
                stored = createV2Data(
                    { [first.id]: first, [second.id]: second },
                    { [popTime]: [first.id, second.id] }
                ).snoooze_v2;
                chromeMock.storage.local.get.mockImplementation(async () => ({ snoooze_v2: structuredClone(stored) }));
                chromeMock.storage.local.set.mockImplementation(async (value: Record<string, unknown>) => {
                    if (value.snoooze_v2) stored = value.snoooze_v2 as TestStorageV2;
                });
                chromeMock.windows.getLastFocused.mockRejectedValue(new Error('No last-focused window'));
            });

            afterEach(() => {
                chromeMock.storage.local.set.mockReset();
                chromeMock.windows.create.mockReset();
                chromeMock.tabs.create.mockReset();
            });

            test('opens the new window with the first tab instead of a blank page', async () => {
                chromeMock.windows.create.mockResolvedValue({ id: 555, tabs: [{ id: 1 }] });

                await runPopCheckWithTimers();

                // An empty windows.create({}) would leave a blank new-tab page next to the restored tabs
                expect(chromeMock.windows.create).toHaveBeenCalledTimes(1);
                expect(chromeMock.windows.create).toHaveBeenCalledWith({ url: first.url, incognito: false });
                expect(chromeMock.tabs.create).toHaveBeenCalledTimes(1);
                expect(chromeMock.tabs.create).toHaveBeenCalledWith({ windowId: 555, url: second.url, active: false });
                expect(stored.items).toEqual({});
            });

            test('lets the next tab open the window when the first one keeps failing', async () => {
                chromeMock.windows.create.mockImplementation(async ({ url }: { url: string }) => {
                    if (url === first.url) throw new Error('Permanent failure');
                    return { id: 555, tabs: [{ id: 1 }] };
                });

                await runPopCheckWithTimers();

                expect(chromeMock.windows.create).toHaveBeenCalledTimes(MAX_RETRIES + 1);
                expect(stored.items[second.id]).toBeUndefined();
                expect(stored.items[first.id].popTime).toBeGreaterThanOrEqual(MOCK_TIME + RESCHEDULE_DELAY_MS);
            });

            test('does not count a window without the tab as restored', async () => {
                chromeMock.windows.create.mockImplementation(async ({ url }: { url: string }) =>
                    url === first.url ? { id: 444, tabs: [] } : { id: 555, tabs: [{ id: 1 }] });

                await runPopCheckWithTimers();

                expect(chromeMock.windows.remove).toHaveBeenCalledWith(444);
                expect(stored.items[first.id].popTime).toBeGreaterThanOrEqual(MOCK_TIME + RESCHEDULE_DELAY_MS);
                expect(stored.items[second.id]).toBeUndefined();
            });
        });

        test('should not reject when the initial storage read fails', async () => {
            // popCheck is called fire-and-forget, so any rejection would be unhandled
            const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
            chromeMock.storage.local.get.mockRejectedValue(new Error('storage unavailable'));

            try {
                await expect(popCheck()).resolves.toBe(0);
                expect(consoleError).toHaveBeenCalledWith('Failed to restore snoozed tabs:', expect.any(Error));
            } finally {
                consoleError.mockRestore();
            }
        });
    });

    describe('getSnoozedTabsV2', () => {
        test('returns valid V2 data as-is', async () => {
            const popTime = MOCK_TIME + 1000;
            const id = 'tab-1';
            const item = createItem(id, popTime);
            const validV2 = {
                snoooze_v2: {
                    version: 2,
                    items: { [id]: item },
                    schedule: { [popTime]: [id] }
                }
            };
            chromeMock.storage.local.get.mockResolvedValue(validV2);

            const result = await getSnoozedTabsV2();

            expect(result).toEqual(validV2.snoooze_v2);
            // Should not call set (no sanitization needed)
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });

        test('sanitizes invalid V2 data and persists', async () => {
            const popTime = MOCK_TIME + 1000;
            const id = 'tab-1';
            const item = createItem(id, popTime);
            const invalidV2 = {
                snoooze_v2: {
                    version: 2,
                    items: { [id]: item },
                    schedule: { [popTime]: [id, 'missing-id'] } // orphaned reference
                }
            };
            chromeMock.storage.local.get.mockResolvedValue(invalidV2);

            const result = await getSnoozedTabsV2();

            // Should return sanitized V2 data
            expect(result.version).toBe(2);
            expect(result.items).toEqual({ [id]: item });
            expect(result.schedule[popTime]).toEqual([id]); // missing-id removed

            // Should have persisted sanitized data
            expect(chromeMock.storage.local.set).toHaveBeenCalledWith(
                expect.objectContaining({
                    snoooze_v2: expect.objectContaining({
                        version: 2,
                        schedule: { [popTime]: [id] }
                    })
                })
            );
        });

        test('returns empty V2 structure for missing data', async () => {
            chromeMock.storage.local.get.mockResolvedValue({});

            const result = await getSnoozedTabsV2();

            expect(result).toEqual({
                version: 2,
                items: {},
                schedule: {}
            });
        });

        test('adds version field when missing', async () => {
            const popTime = MOCK_TIME + 1000;
            const id = 'tab-1';
            const item = createItem(id, popTime);
            const v2WithoutVersion = {
                snoooze_v2: {
                    items: { [id]: item },
                    schedule: { [popTime]: [id] }
                }
            };
            chromeMock.storage.local.get.mockResolvedValue(v2WithoutVersion);

            const result = await getSnoozedTabsV2();

            expect(result.version).toBe(2);
            expect(result.items).toEqual({ [id]: item });
        });
    });

    describe('importTabs', () => {
        test('imports V2 data and merges with existing data', async () => {
            // Existing data
            const existingItem = createItem('existing-1', MOCK_TIME + 1000);
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: {
                    version: 2,
                    items: { 'existing-1': existingItem },
                    schedule: { [MOCK_TIME + 1000]: ['existing-1'] }
                }
            });

            // Import data
            const importItem = createItem('import-1', MOCK_TIME + 2000);
            const importData = {
                version: 2,
                items: { 'import-1': importItem },
                schedule: { [MOCK_TIME + 2000]: ['import-1'] }
            };

            const result = await importTabs(importData);

            expect(result).toMatchObject({ success: true, addedCount: 1 });

            // Should merge both items
            expect(chromeMock.storage.local.set).toHaveBeenCalledWith(
                expect.objectContaining({
                    snoooze_v2: expect.objectContaining({
                        version: 2,
                        items: expect.objectContaining({
                            'existing-1': existingItem,
                            'import-1': importItem
                        })
                    })
                })
            );
        });

        test('imports V1 data by migrating to V2 first', async () => {
            // Empty existing data
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });

            // V1 format data
            const v1Data = {
                tabCount: 1,
                [MOCK_TIME + 1000]: [{
                    url: TAB_URL,
                    title: TAB_TITLE,
                    creationTime: MOCK_TIME - 3600000,
                    popTime: MOCK_TIME + 1000
                }]
            };

            const result = await importTabs(v1Data);

            expect(result).toMatchObject({ success: true, addedCount: 1 });

            // Should save V2 format
            expect(chromeMock.storage.local.set).toHaveBeenCalledWith(
                expect.objectContaining({
                    snoooze_v2: expect.objectContaining({
                        version: 2,
                        items: expect.any(Object),
                        schedule: expect.any(Object)
                    })
                })
            );
        });

        test('generates new UUID when ID collision occurs', async () => {
            const popTime = MOCK_TIME + 1000;
            const existingItem = createItem('collision-id', popTime);

            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: {
                    version: 2,
                    items: { 'collision-id': existingItem },
                    schedule: { [popTime]: ['collision-id'] }
                }
            });

            // Import data with same ID
            const importItem = createItem('collision-id', MOCK_TIME + 2000, { title: 'New Title' });
            const importData = {
                version: 2,
                items: { 'collision-id': importItem },
                schedule: { [MOCK_TIME + 2000]: ['collision-id'] }
            };

            // Mock UUID to return predictable value
            (generateUUID as Mock).mockReturnValueOnce('new-unique-id');

            const result = await importTabs(importData);

            expect(result).toMatchObject({ success: true, addedCount: 1 });

            // Should have generated new UUID
            expect(generateUUID).toHaveBeenCalled();

            // Should save with both items (original + renamed)
            const mockCalls = chromeMock.storage.local.set.mock.calls as Array<[Record<string, unknown>]>;
            const setCall = mockCalls.find((call) => call[0].snoooze_v2);
            expect(setCall).toBeTruthy();
            const savedData = setCall![0].snoooze_v2 as TestStorageV2;
            expect(Object.keys(savedData.items)).toHaveLength(2);
            expect(savedData.items['collision-id']).toEqual(existingItem);
            expect(savedData.items['new-unique-id']).toBeDefined();
            expect(savedData.items['new-unique-id'].title).toBe('New Title');
        });

        test('sanitizes invalid V2 import data', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });

            // Invalid V2 data (schedule references non-existent item)
            const importData = {
                version: 2,
                items: {
                    'valid-tab': createItem('valid-tab', MOCK_TIME + 1000)
                },
                schedule: {
                    [MOCK_TIME + 1000]: ['valid-tab', 'non-existent']
                }
            };

            const result = await importTabs(importData);

            expect(result).toMatchObject({ success: true, addedCount: 1 });

            // Schedule should not contain non-existent item
            const mockCalls = chromeMock.storage.local.set.mock.calls as Array<[Record<string, unknown>]>;
            const setCall = mockCalls.find((call) => call[0].snoooze_v2);
            expect(setCall).toBeTruthy();
            const savedSchedule = (setCall![0].snoooze_v2 as TestStorageV2).schedule;
            expect(savedSchedule[MOCK_TIME + 1000]).toEqual(['valid-tab']);
        });

        test('drops non-restorable URLs from structurally valid V2 import data', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });

            // Structurally valid V2: only the URL scheme is wrong
            const importData = {
                version: 2,
                items: {
                    'web-tab': createItem('web-tab', MOCK_TIME + 1000),
                    'chrome-tab': createItem('chrome-tab', MOCK_TIME + 1000, { url: 'chrome://settings' }),
                    'js-tab': createItem('js-tab', MOCK_TIME + 2000, { url: 'javascript:alert(1)' })
                },
                schedule: {
                    [MOCK_TIME + 1000]: ['web-tab', 'chrome-tab'],
                    [MOCK_TIME + 2000]: ['js-tab']
                }
            };

            const result = await importTabs(importData);

            expect(result).toMatchObject({ success: true, addedCount: 1 });
            const mockCalls = chromeMock.storage.local.set.mock.calls as Array<[Record<string, unknown>]>;
            const setCall = mockCalls.find((call) => call[0].snoooze_v2);
            expect(setCall).toBeTruthy();
            const saved = setCall![0].snoooze_v2 as TestStorageV2;
            expect(Object.keys(saved.items)).toEqual(['web-tab']);
            expect(saved.schedule).toEqual({ [MOCK_TIME + 1000]: ['web-tab'] });
        });

        test('returns zero addedCount for empty import data', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });

            const result = await importTabs({ version: 2, items: {}, schedule: {} });

            expect(result).toMatchObject({ success: true, addedCount: 0 });
        });

        test('dry run counts the tabs and the already-due ones without saving', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });
            const importData = {
                version: 2,
                items: {
                    'past': createItem('past', 0),
                    'now': createItem('now', MOCK_TIME),
                    'future': createItem('future', MOCK_TIME + 1000)
                },
                schedule: { 0: ['past'], [MOCK_TIME]: ['now'], [MOCK_TIME + 1000]: ['future'] }
            };

            const result = await importTabs(importData, { dryRun: true });

            expect(result).toEqual({ success: true, addedCount: 3, dueCount: 2 });
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });

        test('rejects a file over the per-import limit before saving', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });
            const items: Record<string, SnoozedItemV2> = {};
            for (let i = 0; i <= MAX_IMPORT_ITEMS; i++) {
                items[`tab-${i}`] = createItem(`tab-${i}`, 0);
            }

            const result = await importTabs({ version: 2, items, schedule: { 0: Object.keys(items) } });

            expect(result).toMatchObject({ success: false, error: expect.stringContaining(`up to ${MAX_IMPORT_ITEMS}`) });
            expect(chromeMock.storage.local.set).not.toHaveBeenCalled();
        });

        test('rejects invalid data structure', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });

            const result = await importTabs(['not', 'an', 'object']);

            expect(result).toMatchObject({ success: false, error: expect.any(String) });
        });

        test('rejects future schema version', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });

            // Data with a future version
            const futureData = {
                version: 99,
                items: { 'tab-1': createItem('tab-1', MOCK_TIME + 1000) },
                schedule: { [MOCK_TIME + 1000]: ['tab-1'] }
            };

            const result = await importTabs(futureData);

            expect(result).toMatchObject({ success: false, error: expect.stringContaining('future schema version') });
        });

        test('handles null input gracefully', async () => {
            const result = await importTabs(null);

            expect(result).toEqual({ success: false, error: 'Invalid data structure' });
        });

        test('handles undefined input gracefully', async () => {
            const result = await importTabs(undefined);

            expect(result).toEqual({ success: false, error: 'Invalid data structure' });
        });

        test('returns success with zero count for null version detection', async () => {
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: { version: 2, items: {}, schedule: {} }
            });

            // Empty object that has no recognizable schema
            const result = await importTabs({});

            expect(result).toMatchObject({ success: true, addedCount: 0 });
        });
    });

    describe('getExportData', () => {
        test('returns validated V2 data', async () => {
            const popTime = MOCK_TIME + 1000;
            const item = createItem('tab-1', popTime);
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: {
                    version: 2,
                    items: { 'tab-1': item },
                    schedule: { [popTime]: ['tab-1'] }
                }
            });

            const result = await getExportData();

            expect(result.version).toBe(2);
            expect(result.items['tab-1']).toEqual(item);
            expect(result.schedule[popTime]).toEqual(['tab-1']);
        });

        test('sanitizes data before returning', async () => {
            const popTime = MOCK_TIME + 1000;
            const item = createItem('tab-1', popTime);
            chromeMock.storage.local.get.mockResolvedValue({
                snoooze_v2: {
                    version: 2,
                    items: { 'tab-1': item },
                    schedule: { [popTime]: ['tab-1', 'missing-id'] }
                }
            });

            const result = await getExportData();

            // Should return sanitized data (missing-id removed)
            expect(result.schedule[popTime]).toEqual(['tab-1']);
        });
    });
});
