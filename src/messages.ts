/**
 * Message Passing Contracts
 *
 * Centralizes all message action types, request/response validation,
 * and handler mappings for chrome.runtime messaging.
 */

import type {
  StorageV2,
  SnoozedTabsResponse,
  Settings,
  SnoozedItemV2,
  SuccessResponse,
  ErrorResponse,
  ImportTabsResponse,
  MessageRequest,
  MessageResponse,
  Repeat,
} from './types';
import { isValidPopTime, isValidRepeat } from './utils/validation';

// Re-export types for consumers
export type { StorageV2, Settings, SnoozedItemV2 };

/**
 * Message action constants
 * Centralized source of truth for all message action types
 */
export const MESSAGE_ACTIONS = {
  GET_SNOOZED_TABS_V2: 'getSnoozedTabsV2',
  GET_SETTINGS: 'getSettings',
  SET_SETTINGS: 'setSettings',
  RESTORE_SHORTCUTS: 'restoreShortcuts',
  SNOOZE: 'snooze',
  REMOVE_SNOOZED_TAB: 'removeSnoozedTab',
  CLEAR_ALL_SNOOZED_TABS: 'clearAllSnoozedTabs',
  REMOVE_WINDOW_GROUP: 'removeWindowGroup',
  RESTORE_WINDOW_GROUP: 'restoreWindowGroup',
  IMPORT_TABS: 'importTabs',
  EXPORT_TABS: 'exportTabs',
  REINSERT_SNOOZED_ITEMS: 'reinsertSnoozedItems',
  STOP_REPEATING: 'stopRepeating',
} as const;

export type MessageAction = typeof MESSAGE_ACTIONS[keyof typeof MESSAGE_ACTIONS];

interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validates a message request structure
 */
export function validateMessageRequest(request: unknown): ValidationResult {
  const errors: string[] = [];

  if (!request || typeof request !== 'object') {
    return { valid: false, errors: ['Request must be an object'] };
  }

  const req = request as Record<string, unknown>;

  if (!req.action || typeof req.action !== 'string') {
    errors.push('Request must have an action property of type string');
  }

  const validActions = Object.values(MESSAGE_ACTIONS) as string[];
  if (req.action && !validActions.includes(req.action as string)) {
    errors.push(`Unknown action: ${req.action}`);
  }

  // Action-specific validation
  switch (req.action) {
    case MESSAGE_ACTIONS.SET_SETTINGS:
      if (!req.data || typeof req.data !== 'object') {
        errors.push('setSettings requires data object');
      }
      break;

    case MESSAGE_ACTIONS.RESTORE_SHORTCUTS:
      if (!req.expected || typeof req.expected !== 'object') {
        errors.push('restoreShortcuts requires expected object');
      }
      break;

    case MESSAGE_ACTIONS.SNOOZE:
      if (!req.tab) {
        errors.push('snooze requires tab property');
      }
      if (!isValidPopTime(req.popTime)) {
        errors.push('snooze requires popTime (non-negative integer ms)');
      }
      if (req.repeat !== undefined && !isValidRepeat(req.repeat)) {
        errors.push('snooze repeat must be a valid repeat rule');
      }
      break;

    case MESSAGE_ACTIONS.REMOVE_SNOOZED_TAB:
      if (!req.tab) {
        errors.push('removeSnoozedTab requires tab property');
      }
      break;

    case MESSAGE_ACTIONS.REMOVE_WINDOW_GROUP:
      if (!req.groupId || typeof req.groupId !== 'string') {
        errors.push('removeWindowGroup requires groupId (string)');
      }
      break;

    case MESSAGE_ACTIONS.RESTORE_WINDOW_GROUP:
      if (!req.groupId || typeof req.groupId !== 'string') {
        errors.push('restoreWindowGroup requires groupId (string)');
      }
      if (!isValidPopTime(req.popTime)) {
        errors.push('restoreWindowGroup requires popTime (the earliest popTime shown for the group)');
      }
      break;

    case MESSAGE_ACTIONS.STOP_REPEATING:
      if (!Array.isArray(req.ids) || req.ids.length === 0 || !req.ids.every(id => typeof id === 'string')) {
        errors.push('stopRepeating requires a non-empty ids array of strings');
      }
      break;

    case MESSAGE_ACTIONS.REINSERT_SNOOZED_ITEMS:
      if (!Array.isArray(req.items) || req.items.length === 0) {
        errors.push('reinsertSnoozedItems requires a non-empty items array');
      }
      break;

    case MESSAGE_ACTIONS.IMPORT_TABS:
      if (!req.data || typeof req.data !== 'object') {
        errors.push('importTabs requires data object');
      }
      break;

    // These actions require no additional properties
    case MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2:
    case MESSAGE_ACTIONS.GET_SETTINGS:
    case MESSAGE_ACTIONS.CLEAR_ALL_SNOOZED_TABS:
    case MESSAGE_ACTIONS.EXPORT_TABS:
      break;
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Creates a validated message request
 */
export function createMessage(action: MessageAction, payload: Record<string, unknown> = {}): MessageRequest {
  const request = { action, ...payload };
  const validation = validateMessageRequest(request);

  if (!validation.valid) {
    throw new Error(`Invalid message: ${validation.errors.join(', ')}`);
  }

  return request as MessageRequest;
}

// Tab input for snooze function - matches both chrome.tabs.Tab and SnoozedItemV2
interface SnoozeTabInput {
  url: string;
  title?: string;
  favIconUrl?: string;
  favicon?: string | null;
  index?: number;
  id?: number | string;
}

/**
 * Service dependencies for message handlers
 */
export interface MessageServices {
  getSnoozedTabsV2: () => Promise<SnoozedTabsResponse>;
  clearAllSnoozedTabs: () => Promise<void>;
  getSettings: () => Promise<Settings>;
  setSettings: (data: Partial<Settings>) => Promise<Partial<Settings>>;
  restoreShortcuts: (previous: Record<string, string[]> | undefined, expected: Record<string, string[]>) => Promise<void>;
  snooze: (tab: SnoozeTabInput, popTime: number, groupId?: string | null, repeat?: Repeat) => Promise<void>;
  removeSnoozedTabWrapper: (tab: SnoozedItemV2) => Promise<void>;
  removeWindowGroup: (groupId: string) => Promise<void>;
  restoreWindowGroup: (groupId: string, popTime: number) => Promise<void>;
  stopRepeating: (ids: string[]) => Promise<void>;
  importTabs: (data: unknown, options?: { dryRun?: boolean }) => Promise<ImportTabsResponse>;
  getExportData: () => Promise<StorageV2>;
  reinsertSnoozedItems: (items: SnoozedItemV2[]) => Promise<void>;
}

type MessageHandler = (request: MessageRequest, services: MessageServices) => Promise<MessageResponse>;

/**
 * Message handler registry
 * Maps action types to their handler functions
 */
export const MESSAGE_HANDLERS: Record<MessageAction, MessageHandler> = {
  [MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2]: async (_request, { getSnoozedTabsV2 }) => {
    return await getSnoozedTabsV2();
  },

  [MESSAGE_ACTIONS.GET_SETTINGS]: async (_request, { getSettings }) => {
    return await getSettings();
  },

  [MESSAGE_ACTIONS.SET_SETTINGS]: async (request, { setSettings }) => {
    const req = request as unknown as { data: Partial<Settings> };
    // previous: the stored values this write replaced, for an Undo
    return { success: true, previous: await setSettings(req.data) };
  },

  [MESSAGE_ACTIONS.RESTORE_SHORTCUTS]: async (request, { restoreShortcuts }) => {
    const req = request as unknown as { previous?: Record<string, string[]>; expected: Record<string, string[]> };
    await restoreShortcuts(req.previous, req.expected);
    return { success: true };
  },

  [MESSAGE_ACTIONS.SNOOZE]: async (request, { snooze }) => {
    const req = request as unknown as { tab: SnoozedItemV2 | chrome.tabs.Tab; popTime: number; groupId?: string; repeat?: Repeat };
    // Ensure tab has a URL (chrome.tabs.Tab.url can be undefined)
    if (!req.tab.url) {
      throw new Error('Cannot snooze a tab without a URL');
    }
    const tabWithUrl = { ...req.tab, url: req.tab.url };
    await snooze(tabWithUrl, req.popTime, req.groupId, req.repeat);
    return { success: true };
  },

  [MESSAGE_ACTIONS.REMOVE_SNOOZED_TAB]: async (request, { removeSnoozedTabWrapper }) => {
    const req = request as unknown as { tab: SnoozedItemV2 };
    await removeSnoozedTabWrapper(req.tab);
    return { success: true };
  },

  [MESSAGE_ACTIONS.CLEAR_ALL_SNOOZED_TABS]: async (_request, { clearAllSnoozedTabs }) => {
    await clearAllSnoozedTabs();
    return { success: true };
  },

  [MESSAGE_ACTIONS.REMOVE_WINDOW_GROUP]: async (request, { removeWindowGroup }) => {
    const req = request as unknown as { groupId: string };
    await removeWindowGroup(req.groupId);
    return { success: true };
  },

  [MESSAGE_ACTIONS.RESTORE_WINDOW_GROUP]: async (request, { restoreWindowGroup }) => {
    const req = request as unknown as { groupId: string; popTime: number };
    await restoreWindowGroup(req.groupId, req.popTime);
    return { success: true };
  },

  [MESSAGE_ACTIONS.STOP_REPEATING]: async (request, { stopRepeating }) => {
    const req = request as unknown as { ids: string[] };
    await stopRepeating(req.ids);
    return { success: true };
  },

  [MESSAGE_ACTIONS.IMPORT_TABS]: async (request, { importTabs }) => {
    const req = request as unknown as { data: unknown; dryRun?: unknown };
    return await importTabs(req.data, { dryRun: req.dryRun === true });
  },

  [MESSAGE_ACTIONS.EXPORT_TABS]: async (_request, { getExportData }) => {
    return await getExportData();
  },

  [MESSAGE_ACTIONS.REINSERT_SNOOZED_ITEMS]: async (request, { reinsertSnoozedItems }) => {
    const req = request as unknown as { items: SnoozedItemV2[] };
    await reinsertSnoozedItems(req.items);
    return { success: true };
  },
};

/**
 * Dispatches a message to the appropriate handler
 */
export async function dispatchMessage(request: MessageRequest, services: MessageServices): Promise<MessageResponse> {
  // Validate request
  const validation = validateMessageRequest(request);
  if (!validation.valid) {
    throw new Error(validation.errors.join(', '));
  }

  // Get handler
  const handler = MESSAGE_HANDLERS[request.action as MessageAction];
  if (!handler) {
    throw new Error(`No handler registered for action: ${request.action}`);
  }

  // Execute handler
  return await handler(request, services);
}

/**
 * Helper to send a message and handle response
 */
export function sendMessage<T extends MessageResponse = MessageResponse>(
  action: MessageAction,
  payload: Record<string, unknown> = {}
): Promise<T> {
  return new Promise((resolve, reject) => {
    const message = createMessage(action, payload);

    chrome.runtime.sendMessage(message, (response: T | { error: string }) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (response && 'error' in response) {
        reject(new Error(response.error));
        return;
      }

      resolve(response as T);
    });
  });
}
