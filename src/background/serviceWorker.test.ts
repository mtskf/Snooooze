import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NOTIFICATION_ICON_URL } from '../utils/constants';

// Chrome resolves a relative iconUrl against the service worker's URL
// (assets/background.js), so notifications must get the absolute getURL result.
const EXPECTED_ICON_URL = `chrome-extension://fake-id/${NOTIFICATION_ICON_URL}`;

// Mock snoozeLogic module
vi.mock('./snoozeLogic', () => ({
  initStorage: vi.fn().mockResolvedValue(undefined),
  popCheck: vi.fn().mockResolvedValue(undefined),
  snooze: vi.fn(),
  removeSnoozedTabWrapper: vi.fn(),
  removeWindowGroup: vi.fn(),
  restoreWindowGroup: vi.fn(),
  getSnoozedTabsV2: vi.fn(),
  clearAllSnoozedTabs: vi.fn(),
  getSettings: vi.fn(),
  setSettings: vi.fn(),
  resetShortcuts: vi.fn(),
  restoreShortcuts: vi.fn(),
  importTabs: vi.fn(),
  getExportData: vi.fn(),
  reinsertSnoozedItems: vi.fn(),
  stopRepeating: vi.fn(),
}));

describe('serviceWorker notification click handler', () => {
  let notificationClickHandler: ((notificationId: string) => void) | null;
  let tabsCreateMock: ReturnType<typeof vi.fn>;
  let runtimeGetURLMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    // Capture the notification click handler when registered
    notificationClickHandler = null;
    tabsCreateMock = vi.fn().mockResolvedValue({});
    runtimeGetURLMock = vi.fn((path: string) => `chrome-extension://fake-id/${path}`);

    // Setup chrome API mocks
    globalThis.chrome = {
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
        getURL: runtimeGetURLMock,
      },
      alarms: {
        onAlarm: { addListener: vi.fn() },
        create: vi.fn(),
        get: vi.fn().mockResolvedValue(undefined),
      },
      notifications: {
        onClicked: {
          addListener: vi.fn((handler: (notificationId: string) => void) => {
            notificationClickHandler = handler;
          }),
        },
        create: vi.fn(),
      },
      storage: {
        local: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn().mockResolvedValue(undefined),
        },
        session: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn().mockResolvedValue(undefined),
          remove: vi.fn().mockResolvedValue(undefined),
        },
      },
      tabs: {
        create: tabsCreateMock,
      },
    } as unknown as typeof chrome;
  });

  afterEach(() => {
    vi.resetModules();
  });

  async function importServiceWorker() {
    // Dynamic import to ensure mocks are set up first
    await import('./serviceWorker');
  }

  it('opens Options page when storage-warning notification is clicked', async () => {
    await importServiceWorker();

    expect(notificationClickHandler).not.toBeNull();

    // Trigger click on storage-warning notification
    notificationClickHandler!('storage-warning');

    expect(tabsCreateMock).toHaveBeenCalledWith({
      url: 'chrome-extension://fake-id/src/options/index.html',
    });
  });

  it('opens Options page when recovery-notification is clicked', async () => {
    await importServiceWorker();

    expect(notificationClickHandler).not.toBeNull();

    // Trigger click on recovery-notification
    notificationClickHandler!('recovery-notification');

    expect(tabsCreateMock).toHaveBeenCalledWith({
      url: 'chrome-extension://fake-id/src/options/index.html',
    });
  });

  it('opens Options with showFailedTabs param when restore-failed notification is clicked', async () => {
    await importServiceWorker();

    expect(notificationClickHandler).not.toBeNull();

    // Trigger click on restore-failed notification
    notificationClickHandler!('restore-failed');

    expect(tabsCreateMock).toHaveBeenCalledWith({
      url: 'chrome-extension://fake-id/src/options/index.html?showFailedTabs=true',
    });
  });

  it('does nothing for unknown notification IDs', async () => {
    await importServiceWorker();

    expect(notificationClickHandler).not.toBeNull();

    // Trigger click on unknown notification
    notificationClickHandler!('unknown-notification');

    expect(tabsCreateMock).not.toHaveBeenCalled();
  });
});

describe('serviceWorker onInstalled event', () => {
  type InstalledHandler = (details: chrome.runtime.InstalledDetails) => Promise<void>;
  let installedHandler: InstalledHandler | null;
  // The boot checks below run the same for every reason; update is the common one
  const UPDATE = { reason: "update" } as chrome.runtime.InstalledDetails;
  let alarmsCreateMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();

    installedHandler = null;
    alarmsCreateMock = vi.fn().mockResolvedValue(undefined);

    // Setup chrome API mocks
    globalThis.chrome = {
      runtime: {
        onInstalled: {
          addListener: vi.fn((handler: InstalledHandler) => {
            installedHandler = handler;
          }),
        },
        onStartup: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
        getURL: vi.fn((path: string) => `chrome-extension://fake-id/${path}`),
      },
      alarms: {
        onAlarm: { addListener: vi.fn() },
        create: alarmsCreateMock,
        get: vi.fn().mockResolvedValue(undefined),
      },
      notifications: {
        onClicked: { addListener: vi.fn() },
        create: vi.fn().mockResolvedValue(undefined),
      },
      storage: {
        local: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn().mockResolvedValue(undefined),
          getBytesInUse: vi.fn().mockResolvedValue(0),
        },
        session: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn().mockResolvedValue(undefined),
          remove: vi.fn().mockResolvedValue(undefined),
        },
      },
      tabs: {
        create: vi.fn(),
      },
    } as unknown as typeof chrome;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
  });

  async function importServiceWorker() {
    await import('./serviceWorker');
  }

  it('calls initStorage on install', async () => {
    const { initStorage } = await import('./snoozeLogic');

    await importServiceWorker();

    expect(installedHandler).not.toBeNull();

    // Trigger onInstalled event
    await installedHandler!(UPDATE);

    expect(initStorage).toHaveBeenCalledOnce();
  });

  it('creates popCheck alarm with 1 minute interval', async () => {
    await importServiceWorker();

    expect(installedHandler).not.toBeNull();

    // Trigger onInstalled event
    await installedHandler!(UPDATE);

    expect(alarmsCreateMock).toHaveBeenCalledWith('popCheck', { periodInMinutes: 1 });
  });

  it('creates popCheck alarm even when initStorage throws', async () => {
    const { initStorage } = await import('./snoozeLogic');
    vi.mocked(initStorage).mockRejectedValueOnce(new Error('storage broken'));

    await importServiceWorker();

    await installedHandler!(UPDATE);
    // Lookup by name, then create, all before storage init
    const getMock = vi.mocked(globalThis.chrome.alarms.get);
    const createMock = vi.mocked(alarmsCreateMock);
    expect(getMock).toHaveBeenCalledOnce();
    expect(getMock).toHaveBeenCalledWith('popCheck');
    expect(createMock).toHaveBeenCalledOnce();
    expect(createMock).toHaveBeenCalledWith('popCheck', { periodInMinutes: 1 });
    expect(getMock.mock.invocationCallOrder[0]).toBeLessThan(createMock.mock.invocationCallOrder[0]);
    expect(createMock.mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(initStorage).mock.invocationCallOrder[0]);
  });

  it('still runs the boot overdue check and the recovery notice check when initStorage throws', async () => {
    // E.g. a repaired store or the default settings do not fit in the storage quota
    const { initStorage, popCheck } = await import('./snoozeLogic');
    vi.mocked(initStorage).mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    vi.mocked(globalThis.chrome.storage.session.get).mockResolvedValue({ pendingRecoveryNotification: 3 } as never);

    await importServiceWorker();
    await installedHandler!(UPDATE);
    await vi.advanceTimersByTimeAsync(1000);

    expect(popCheck).toHaveBeenCalledOnce();
    expect(globalThis.chrome.notifications.create).toHaveBeenCalledWith('recovery-notification', expect.anything());
  });

  it('keeps an existing popCheck alarm instead of recreating it', async () => {
    (globalThis.chrome.alarms.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      name: 'popCheck', scheduledTime: Date.now() + 30_000, periodInMinutes: 1,
    });

    await importServiceWorker();
    await installedHandler!(UPDATE);

    expect(alarmsCreateMock).not.toHaveBeenCalled();
  });

  it('calls popCheck after 1 second delay', async () => {
    const { popCheck } = await import('./snoozeLogic');

    await importServiceWorker();

    expect(installedHandler).not.toBeNull();

    // Trigger onInstalled event
    const installPromise = installedHandler!(UPDATE);

    // Fast-forward 1 second
    vi.advanceTimersByTime(1000);

    await installPromise;
    await vi.runAllTimersAsync();

    expect(popCheck).toHaveBeenCalledOnce();
  });

  it('opens the welcome on Options once on a first install, and still boots', async () => {
    const { initStorage } = await import('./snoozeLogic');
    await importServiceWorker();

    await installedHandler!({ reason: 'install' } as chrome.runtime.InstalledDetails);

    expect(globalThis.chrome.tabs.create).toHaveBeenCalledOnce();
    expect(globalThis.chrome.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://fake-id/src/options/index.html?welcome',
    });
    expect(initStorage).toHaveBeenCalledOnce();
  });

  it.each(['update', 'chrome_update', 'shared_module_update'])(
    'does not open the welcome on %s',
    async (reason) => {
      await importServiceWorker();

      await installedHandler!({ reason } as chrome.runtime.InstalledDetails);

      expect(globalThis.chrome.tabs.create).not.toHaveBeenCalled();
    }
  );

  it('boots without waiting for the welcome tab to open', async () => {
    const { initStorage } = await import('./snoozeLogic');
    vi.mocked(globalThis.chrome.tabs.create).mockReturnValueOnce(new Promise(() => {}) as never);
    await importServiceWorker();

    await installedHandler!({ reason: 'install' } as chrome.runtime.InstalledDetails);

    expect(alarmsCreateMock).toHaveBeenCalledWith('popCheck', { periodInMinutes: 1 });
    expect(initStorage).toHaveBeenCalledOnce();
    const { popCheck } = await import('./snoozeLogic');
    await vi.advanceTimersByTimeAsync(999);
    expect(popCheck).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(popCheck).toHaveBeenCalledOnce();
  });

  it('still boots when the welcome tab cannot open', async () => {
    const { initStorage } = await import('./snoozeLogic');
    vi.mocked(globalThis.chrome.tabs.create).mockRejectedValueOnce(new Error('no window'));
    await importServiceWorker();

    await installedHandler!({ reason: 'install' } as chrome.runtime.InstalledDetails);

    expect(initStorage).toHaveBeenCalledOnce();
    expect(alarmsCreateMock).toHaveBeenCalledWith('popCheck', { periodInMinutes: 1 });
  });

  // Helper function to reduce test duplication
  async function setupRecoveryNotificationTest(sessionData: {
    pendingRecoveryNotification: number;
    lastRecoveryNotifiedAt?: number;
  }) {
    const sessionGetMock = vi.fn().mockResolvedValue(sessionData);
    const sessionSetMock = vi.fn().mockResolvedValue(undefined);
    const sessionRemoveMock = vi.fn().mockResolvedValue(undefined);
    const notificationsCreateMock = vi.fn().mockResolvedValue(undefined);

    (globalThis.chrome.storage.session.get as ReturnType<typeof vi.fn>) = sessionGetMock;
    (globalThis.chrome.storage.session.set as ReturnType<typeof vi.fn>) = sessionSetMock;
    (globalThis.chrome.storage.session.remove as ReturnType<typeof vi.fn>) = sessionRemoveMock;
    (globalThis.chrome.notifications.create as ReturnType<typeof vi.fn>) = notificationsCreateMock;

    await importServiceWorker();
    expect(installedHandler).not.toBeNull();
    await installedHandler!(UPDATE);

    return { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock };
  }

  it('checks for pending recovery notification', async () => {
    const { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock } =
      await setupRecoveryNotificationTest({ pendingRecoveryNotification: 5 });

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should create notification
    expect(notificationsCreateMock).toHaveBeenCalledWith('recovery-notification', {
      type: 'basic',
      iconUrl: EXPECTED_ICON_URL,
      title: 'Snooooze Data Recovered',
      message: 'Recovered 5 snoozed tabs.',
      priority: 1
    });

    // Should update timestamp
    expect(sessionSetMock).toHaveBeenCalledWith({ lastRecoveryNotifiedAt: expect.any(Number) });

    // Should clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });

  it('suppresses notification when within 5-minute cooldown', async () => {
    const now = Date.now();
    const recentNotification = now - (3 * 60 * 1000); // 3 minutes ago (within 5-min cooldown)

    const { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock } =
      await setupRecoveryNotificationTest({
        pendingRecoveryNotification: 5,
        lastRecoveryNotifiedAt: recentNotification,
      });

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should NOT create notification (within cooldown)
    expect(notificationsCreateMock).not.toHaveBeenCalled();

    // Should NOT update timestamp (notification suppressed)
    expect(sessionSetMock).not.toHaveBeenCalled();

    // Should still clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });

  it('shows notification when cooldown has expired', async () => {
    const now = Date.now();
    const oldNotification = now - (6 * 60 * 1000); // 6 minutes ago (exceeds 5-min cooldown)

    const { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock } =
      await setupRecoveryNotificationTest({
        pendingRecoveryNotification: 3,
        lastRecoveryNotifiedAt: oldNotification,
      });

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should create notification (cooldown expired)
    expect(notificationsCreateMock).toHaveBeenCalledWith('recovery-notification', {
      type: 'basic',
      iconUrl: EXPECTED_ICON_URL,
      title: 'Snooooze Data Recovered',
      message: 'Recovered 3 snoozed tabs.',
      priority: 1
    });

    // Should update timestamp
    expect(sessionSetMock).toHaveBeenCalledWith({ lastRecoveryNotifiedAt: expect.any(Number) });

    // Should clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });

  it('shows notification when lastRecoveryNotifiedAt is undefined (first time)', async () => {
    const { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock } =
      await setupRecoveryNotificationTest({
        pendingRecoveryNotification: 2,
        // lastRecoveryNotifiedAt is undefined (first time)
      });

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should create notification (first time, no previous notification)
    expect(notificationsCreateMock).toHaveBeenCalledWith('recovery-notification', {
      type: 'basic',
      iconUrl: EXPECTED_ICON_URL,
      title: 'Snooooze Data Recovered',
      message: 'Recovered 2 snoozed tabs.',
      priority: 1
    });

    // Should update timestamp
    expect(sessionSetMock).toHaveBeenCalledWith({ lastRecoveryNotifiedAt: expect.any(Number) });

    // Should clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });

  it('suppresses notification at exactly 5-minute boundary', async () => {
    const now = Date.now();
    const NOTIFICATION_COOLDOWN = 5 * 60 * 1000;
    const exactBoundary = now - NOTIFICATION_COOLDOWN; // Exactly 5 minutes

    const { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock } =
      await setupRecoveryNotificationTest({
        pendingRecoveryNotification: 4,
        lastRecoveryNotifiedAt: exactBoundary,
      });

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should NOT create notification (boundary case: condition uses > not >=)
    expect(notificationsCreateMock).not.toHaveBeenCalled();

    // Should NOT update timestamp
    expect(sessionSetMock).not.toHaveBeenCalled();

    // Should still clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });

  it('shows corruption message when zero tabs recovered', async () => {
    const { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock } =
      await setupRecoveryNotificationTest({
        pendingRecoveryNotification: 0, // Corruption case
      });

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should create notification with corruption message
    expect(notificationsCreateMock).toHaveBeenCalledWith('recovery-notification', {
      type: 'basic',
      iconUrl: EXPECTED_ICON_URL,
      title: 'Snooooze Data Recovered',
      message: 'Snoozed tabs data was reset due to corruption.',
      priority: 1
    });

    // Should update timestamp
    expect(sessionSetMock).toHaveBeenCalledWith({ lastRecoveryNotifiedAt: expect.any(Number) });

    // Should clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });

  it('uses singular "tab" when recovering one tab', async () => {
    const { sessionGetMock, sessionSetMock, sessionRemoveMock, notificationsCreateMock } =
      await setupRecoveryNotificationTest({
        pendingRecoveryNotification: 1, // Singular case
      });

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should create notification with singular "tab" (no 's')
    expect(notificationsCreateMock).toHaveBeenCalledWith('recovery-notification', {
      type: 'basic',
      iconUrl: EXPECTED_ICON_URL,
      title: 'Snooooze Data Recovered',
      message: 'Recovered 1 snoozed tab.',
      priority: 1
    });

    // Should update timestamp
    expect(sessionSetMock).toHaveBeenCalledWith({ lastRecoveryNotifiedAt: expect.any(Number) });

    // Should clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });
});

describe('serviceWorker onStartup event', () => {
  let startupHandler: (() => Promise<void>) | null;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();

    startupHandler = null;

    // Setup chrome API mocks
    globalThis.chrome = {
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onStartup: {
          addListener: vi.fn((handler: () => Promise<void>) => {
            startupHandler = handler;
          }),
        },
        onMessage: { addListener: vi.fn() },
        getURL: vi.fn((path: string) => `chrome-extension://fake-id/${path}`),
      },
      alarms: {
        onAlarm: { addListener: vi.fn() },
        create: vi.fn(),
        get: vi.fn().mockResolvedValue(undefined),
      },
      notifications: {
        onClicked: { addListener: vi.fn() },
        create: vi.fn().mockResolvedValue(undefined),
      },
      storage: {
        local: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn().mockResolvedValue(undefined),
          getBytesInUse: vi.fn().mockResolvedValue(0),
        },
        session: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn().mockResolvedValue(undefined),
          remove: vi.fn().mockResolvedValue(undefined),
        },
      },
      tabs: {
        create: vi.fn(),
      },
    } as unknown as typeof chrome;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
  });

  async function importServiceWorker() {
    await import('./serviceWorker');
  }

  it('calls initStorage on startup', async () => {
    const { initStorage } = await import('./snoozeLogic');

    await importServiceWorker();

    expect(startupHandler).not.toBeNull();

    // Trigger onStartup event
    await startupHandler!();

    expect(initStorage).toHaveBeenCalledOnce();
  });

  it('the popCheck alarm also shows a pending recovery notification', async () => {
    let alarmHandler: ((alarm: chrome.alarms.Alarm) => void) | null = null;
    vi.mocked(globalThis.chrome.alarms.onAlarm.addListener).mockImplementation(((handler: (alarm: chrome.alarms.Alarm) => void) => {
      alarmHandler = handler;
    }) as typeof chrome.alarms.onAlarm.addListener);
    // A repair outside startup (e.g. on read) queued a count
    vi.mocked(globalThis.chrome.storage.session.get).mockResolvedValue({ pendingRecoveryNotification: 2 } as never);

    await importServiceWorker();
    alarmHandler!({ name: 'popCheck' } as chrome.alarms.Alarm);
    await vi.waitFor(() => {
      expect(globalThis.chrome.notifications.create).toHaveBeenCalledWith('recovery-notification', expect.objectContaining({
        message: 'Recovered 2 snoozed tabs.',
      }));
    });
    expect(globalThis.chrome.storage.session.remove).toHaveBeenCalledWith('pendingRecoveryNotification');
  });

  it('the alarm shows a recovery that its own popCheck queued', async () => {
    let alarmHandler: ((alarm: chrome.alarms.Alarm) => void) | null = null;
    vi.mocked(globalThis.chrome.alarms.onAlarm.addListener).mockImplementation(((handler: (alarm: chrome.alarms.Alarm) => void) => {
      alarmHandler = handler;
    }) as typeof chrome.alarms.onAlarm.addListener);
    const session: Record<string, unknown> = {};
    vi.mocked(globalThis.chrome.storage.session.get).mockImplementation((async () => ({ ...session })) as never);
    vi.mocked(globalThis.chrome.storage.session.remove).mockImplementation((async (k: string) => { delete session[k]; }) as never);
    // popCheck's read repairs storage and queues the count only after a delay
    const { popCheck } = await import('./snoozeLogic');
    vi.mocked(popCheck).mockImplementation(async () => {
      await new Promise(r => setTimeout(r, 100));
      session.pendingRecoveryNotification = 3;
      return 0;
    });

    await importServiceWorker();
    alarmHandler!({ name: 'popCheck' } as chrome.alarms.Alarm);
    await vi.advanceTimersByTimeAsync(200);

    expect(globalThis.chrome.notifications.create).toHaveBeenCalledWith('recovery-notification', expect.objectContaining({
      message: 'Recovered 3 snoozed tabs.',
    }));
    expect(session.pendingRecoveryNotification).toBeUndefined();
  });

  it('overlapping boot and alarm show one recovery notification', async () => {
    let alarmHandler: ((alarm: chrome.alarms.Alarm) => void) | null = null;
    vi.mocked(globalThis.chrome.alarms.onAlarm.addListener).mockImplementation(((handler: (alarm: chrome.alarms.Alarm) => void) => {
      alarmHandler = handler;
    }) as typeof chrome.alarms.onAlarm.addListener);
    // Stateful session storage so a stamped cooldown is seen by the second check
    const session: Record<string, unknown> = { pendingRecoveryNotification: 1 };
    vi.mocked(globalThis.chrome.storage.session.get).mockImplementation((async () => ({ ...session })) as never);
    vi.mocked(globalThis.chrome.storage.session.set).mockImplementation((async (v: Record<string, unknown>) => { Object.assign(session, v); }) as never);
    vi.mocked(globalThis.chrome.storage.session.remove).mockImplementation((async (k: string) => { delete session[k]; }) as never);
    let finishCreate!: () => void;
    vi.mocked(globalThis.chrome.notifications.create).mockImplementation((() => new Promise<void>(r => { finishCreate = r; })) as never);

    await importServiceWorker();
    const boot = startupHandler!();
    alarmHandler!({ name: 'popCheck' } as chrome.alarms.Alarm);
    await vi.waitFor(() => expect(globalThis.chrome.notifications.create).toHaveBeenCalled());
    finishCreate();
    await boot;
    await vi.advanceTimersByTimeAsync(0);

    expect(globalThis.chrome.notifications.create).toHaveBeenCalledTimes(1);
  });

  it('recreates the popCheck alarm when it is missing', async () => {
    await importServiceWorker();
    await startupHandler!();

    expect(globalThis.chrome.alarms.get).toHaveBeenCalledWith('popCheck');
    expect(globalThis.chrome.alarms.create).toHaveBeenCalledWith('popCheck', { periodInMinutes: 1 });
  });

  it('recreates the popCheck alarm even when initStorage throws', async () => {
    const { initStorage } = await import('./snoozeLogic');
    vi.mocked(initStorage).mockRejectedValueOnce(new Error('storage broken'));

    await importServiceWorker();

    await startupHandler!();
    // Lookup by name, then create, all before storage init
    const getMock = vi.mocked(globalThis.chrome.alarms.get);
    const createMock = vi.mocked(globalThis.chrome.alarms.create);
    expect(getMock).toHaveBeenCalledOnce();
    expect(getMock).toHaveBeenCalledWith('popCheck');
    expect(createMock).toHaveBeenCalledOnce();
    expect(createMock).toHaveBeenCalledWith('popCheck', { periodInMinutes: 1 });
    expect(getMock.mock.invocationCallOrder[0]).toBeLessThan(createMock.mock.invocationCallOrder[0]);
    expect(createMock.mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(initStorage).mock.invocationCallOrder[0]);
  });

  it('continues startup when alarm creation fails', async () => {
    const { initStorage, popCheck } = await import('./snoozeLogic');
    (globalThis.chrome.alarms.create as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('alarms down'));
    const sessionGetMock = vi.fn().mockResolvedValue({});
    (globalThis.chrome.storage.session.get as ReturnType<typeof vi.fn>) = sessionGetMock;
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await importServiceWorker();
    await startupHandler!();
    await vi.runAllTimersAsync();

    expect(initStorage).toHaveBeenCalledOnce();
    expect(popCheck).toHaveBeenCalledOnce();
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);
  });

  it('creates the alarm and continues startup when the alarm lookup fails', async () => {
    const { initStorage, popCheck } = await import('./snoozeLogic');
    (globalThis.chrome.alarms.get as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('lookup failed'));
    const sessionGetMock = vi.fn().mockResolvedValue({});
    (globalThis.chrome.storage.session.get as ReturnType<typeof vi.fn>) = sessionGetMock;
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await importServiceWorker();
    await startupHandler!();
    await vi.runAllTimersAsync();

    expect(globalThis.chrome.alarms.create).toHaveBeenCalledOnce();
    expect(globalThis.chrome.alarms.create).toHaveBeenCalledWith('popCheck', { periodInMinutes: 1 });
    expect(initStorage).toHaveBeenCalledOnce();
    expect(popCheck).toHaveBeenCalledOnce();
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);
  });

  it('keeps an existing popCheck alarm on startup', async () => {
    (globalThis.chrome.alarms.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      name: 'popCheck', scheduledTime: Date.now() + 30_000, periodInMinutes: 1,
    });

    await importServiceWorker();
    await startupHandler!();

    expect(globalThis.chrome.alarms.create).not.toHaveBeenCalled();
  });

  it('calls popCheck after 1 second delay', async () => {
    const { popCheck } = await import('./snoozeLogic');

    await importServiceWorker();

    expect(startupHandler).not.toBeNull();

    // Trigger onStartup event
    const startupPromise = startupHandler!();

    // Fast-forward 1 second
    vi.advanceTimersByTime(1000);

    await startupPromise;
    await vi.runAllTimersAsync();

    expect(popCheck).toHaveBeenCalledOnce();
  });

  it('checks for pending recovery notification', async () => {
    const sessionGetMock = vi.fn().mockResolvedValue({
      pendingRecoveryNotification: 3,
    });
    const sessionSetMock = vi.fn().mockResolvedValue(undefined);
    const sessionRemoveMock = vi.fn().mockResolvedValue(undefined);
    const notificationsCreateMock = vi.fn().mockResolvedValue(undefined);

    (globalThis.chrome.storage.session.get as ReturnType<typeof vi.fn>) = sessionGetMock;
    (globalThis.chrome.storage.session.set as ReturnType<typeof vi.fn>) = sessionSetMock;
    (globalThis.chrome.storage.session.remove as ReturnType<typeof vi.fn>) = sessionRemoveMock;
    (globalThis.chrome.notifications.create as ReturnType<typeof vi.fn>) = notificationsCreateMock;

    await importServiceWorker();

    expect(startupHandler).not.toBeNull();

    // Trigger onStartup event
    await startupHandler!();

    // Should check for pending recovery notification
    expect(sessionGetMock).toHaveBeenCalledWith(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    // Should create notification
    expect(notificationsCreateMock).toHaveBeenCalledWith('recovery-notification', {
      type: 'basic',
      iconUrl: EXPECTED_ICON_URL,
      title: 'Snooooze Data Recovered',
      message: 'Recovered 3 snoozed tabs.',
      priority: 1
    });

    // Should update timestamp
    expect(sessionSetMock).toHaveBeenCalledWith({ lastRecoveryNotifiedAt: expect.any(Number) });

    // Should clear pending flag
    expect(sessionRemoveMock).toHaveBeenCalledWith('pendingRecoveryNotification');
  });
});

describe('serviceWorker onMessage listener', () => {
  type MessageListener = (request: unknown, sender: chrome.runtime.MessageSender, sendResponse: (response?: unknown) => void) => unknown;
  let messageListener: MessageListener | null;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    messageListener = null;
    vi.stubGlobal('chrome', {
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn((listener: MessageListener) => { messageListener = listener; }) },
      },
      alarms: { onAlarm: { addListener: vi.fn() } },
      notifications: { onClicked: { addListener: vi.fn() } },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  // Returning true keeps the channel open: the reply is sent after the async handler settles
  it('keeps the channel open and replies with the handler result', async () => {
    const { getSnoozedTabsV2 } = await import('./snoozeLogic');
    const data = { version: 2, items: {}, schedule: {} };
    vi.mocked(getSnoozedTabsV2).mockResolvedValueOnce(data);
    await import('./serviceWorker');
    const sendResponse = vi.fn();

    expect(messageListener!({ action: 'getSnoozedTabsV2' }, {}, sendResponse)).toBe(true);

    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith(data));
  });

  it('replies with the error message when the handler throws', async () => {
    const { getSnoozedTabsV2 } = await import('./snoozeLogic');
    vi.mocked(getSnoozedTabsV2).mockRejectedValueOnce(new Error('storage broken'));
    await import('./serviceWorker');
    const sendResponse = vi.fn();

    messageListener!({ action: 'getSnoozedTabsV2' }, {}, sendResponse);

    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ error: 'storage broken' }));
  });
});
