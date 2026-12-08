/**
 * Snooooze
 * background.ts (Manifest V3 Service Worker)
 */

import type { MessageServices } from '../messages';
import {
  initStorage,
  popCheck,
  snooze,
  removeSnoozedTabWrapper,
  removeWindowGroup,
  restoreWindowGroup,
  getSnoozedTabsV2,
  clearAllSnoozedTabs,
  getSettings,
  setSettings,
  resetShortcuts,
  restoreShortcuts,
  importTabs,
  getExportData,
  reinsertSnoozedItems,
  stopRepeating,
} from "./snoozeLogic";
import { dispatchMessage } from "../messages";
import { storage, tabs, notifications, alarms, runtime } from "../utils/ChromeApi";
import { NOTIFICATION_ICON_URL, OPTIONS_PAGE_PATH } from "../utils/constants";

const POP_CHECK_ALARM = "popCheck";

// Install/update and browser startup share one boot sequence.
// The alarm is ensured first so restores keep running even if initStorage throws.
async function onBoot(): Promise<void> {
  await ensurePopCheckAlarm();
  // A failed init (e.g. a write over the storage quota) must not skip the checks below:
  // popCheck reads and repairs storage on its own
  await initStorage().catch(e => console.error('Storage init failed:', e));
  // Check for overdue tabs immediately
  setTimeout(() => popCheck(), 1000);
  await checkPendingRecoveryNotification();
}

// Only create when missing: recreating would reset the schedule of a live alarm.
// A failed lookup reads as missing on purpose: a reset schedule costs at most a minute,
// a skipped create stops restores entirely.
// Never throws: boot must still validate storage and restore overdue tabs without the alarm.
async function ensurePopCheckAlarm(): Promise<void> {
  try {
    if (!(await alarms.get(POP_CHECK_ALARM))) {
      await alarms.create(POP_CHECK_ALARM, { periodInMinutes: 1 });
    }
  } catch {
    // Already logged by the alarms wrapper.
  }
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  // First install only: an extension or Chrome update must not show it again.
  // Not awaited, and a failure only logs: boot must run either way.
  if (reason === "install") {
    tabs.create({ url: runtime.getURL(`${OPTIONS_PAGE_PATH}?welcome`) }).catch(() => {});
  }
  return onBoot();
});
chrome.runtime.onStartup.addListener(onBoot);

chrome.alarms.onAlarm.addListener((alarm: chrome.alarms.Alarm) => {
  if (alarm.name === POP_CHECK_ALARM) {
    // popCheck's read may repair storage and queue a count, so check after it.
    // Storage can be repaired on any read, not only at boot; this surfaces it within a minute.
    popCheck().finally(checkPendingRecoveryNotification);
  }
});

// Message listener for communication with Popup/Options
chrome.runtime.onMessage.addListener((
  request: unknown,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void
) => {
  handleMessage(request, sendResponse);
  return true; // Indicates async response
});

async function handleMessage(
  request: unknown,
  sendResponse: (response: unknown) => void
): Promise<void> {
  try {
    // Create services object with all dependencies needed by message handlers
    const services: MessageServices = {
      getSnoozedTabsV2,
      clearAllSnoozedTabs,
      getSettings,
      setSettings,
      resetShortcuts,
      restoreShortcuts,
      snooze,
      removeSnoozedTabWrapper,
      removeWindowGroup,
      restoreWindowGroup,
      importTabs,
      getExportData,
      reinsertSnoozedItems,
      stopRepeating,
    };

    // Dispatch to appropriate handler using message contract
    const response = await dispatchMessage(request as Parameters<typeof dispatchMessage>[0], services);
    sendResponse(response);
  } catch (error) {
    sendResponse({ error: (error as Error).message });
  }
}

// Boot and the alarm both check; chaining keeps one pending count from showing twice
let recoveryNotificationCheck = Promise.resolve();

function checkPendingRecoveryNotification(): Promise<void> {
  recoveryNotificationCheck = recoveryNotificationCheck.then(showPendingRecoveryNotification);
  return recoveryNotificationCheck;
}

/**
 * Show a pending recovery notification (with deduplication). Never throws.
 */
async function showPendingRecoveryNotification(): Promise<void> {
  try {
    // Check if there's a pending notification from a storage repair
    const session = await storage.getSession(['pendingRecoveryNotification', 'lastRecoveryNotifiedAt']);

    if (session.pendingRecoveryNotification !== undefined) {
      const tabCount = session.pendingRecoveryNotification as number;
      const now = Date.now();
      const NOTIFICATION_COOLDOWN = 5 * 60 * 1000; // 5 minutes

      const lastNotified = session.lastRecoveryNotifiedAt as number | undefined;

      // Check if we recently showed a notification
      if (!lastNotified || (now - lastNotified) > NOTIFICATION_COOLDOWN) {
        // Show notification
        await notifications.create('recovery-notification', {
          type: 'basic',
          iconUrl: runtime.getURL(NOTIFICATION_ICON_URL),
          title: 'Snooooze Data Recovered',
          message: tabCount > 0
            ? `Recovered ${tabCount} snoozed tab${tabCount > 1 ? 's' : ''}.`
            : 'Snoozed tabs data was reset due to corruption.',
          priority: 1
        });

        // Update timestamp
        await storage.setSession({ lastRecoveryNotifiedAt: now });
      }

      // Clear the pending flag
      await storage.removeSession('pendingRecoveryNotification');
    }
  } catch (e) {
    // Notification failed, but don't crash
    console.warn('Recovery notification failed:', e);
  }
}

// Notification click handler - open Options page
chrome.notifications.onClicked.addListener((notificationId: string) => {
  if (notificationId === 'storage-warning' || notificationId === 'recovery-notification') {
    tabs.create({ url: runtime.getURL(OPTIONS_PAGE_PATH) });
  } else if (notificationId === 'restore-failed') {
    // Open Options with showFailedTabs query param to trigger Dialog
    tabs.create({ url: runtime.getURL(`${OPTIONS_PAGE_PATH}?showFailedTabs=true`) });
  }
});
