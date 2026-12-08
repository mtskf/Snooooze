import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  MESSAGE_ACTIONS,
  validateMessageRequest,
  createMessage,
  MESSAGE_HANDLERS,
  dispatchMessage,
  sendMessage,
  type MessageAction,
} from './messages';

describe('messages', () => {
  describe('MESSAGE_ACTIONS', () => {
    it('defines all expected action constants', () => {
      expect(MESSAGE_ACTIONS).toHaveProperty('GET_SNOOZED_TABS_V2');
      expect(MESSAGE_ACTIONS).toHaveProperty('GET_SETTINGS');
      expect(MESSAGE_ACTIONS).toHaveProperty('SET_SETTINGS');
      expect(MESSAGE_ACTIONS).toHaveProperty('SNOOZE');
      expect(MESSAGE_ACTIONS).toHaveProperty('REMOVE_SNOOZED_TAB');
      expect(MESSAGE_ACTIONS).toHaveProperty('CLEAR_ALL_SNOOZED_TABS');
      expect(MESSAGE_ACTIONS).toHaveProperty('REMOVE_WINDOW_GROUP');
      expect(MESSAGE_ACTIONS).toHaveProperty('RESTORE_WINDOW_GROUP');
      expect(MESSAGE_ACTIONS).toHaveProperty('IMPORT_TABS');
      expect(MESSAGE_ACTIONS).toHaveProperty('EXPORT_TABS');
      expect(MESSAGE_ACTIONS).toHaveProperty('REINSERT_SNOOZED_ITEMS');
    });

    it('uses correct action string values', () => {
      expect(MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2).toBe('getSnoozedTabsV2');
      expect(MESSAGE_ACTIONS.SNOOZE).toBe('snooze');
    });
  });

  describe('validateMessageRequest', () => {
    it('validates valid getSnoozedTabsV2 request', () => {
      const request = { action: MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2 };
      const result = validateMessageRequest(request);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it('rejects non-object requests', () => {
      const result = validateMessageRequest(null);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Request must be an object');
    });

    it('rejects requests without action', () => {
      const result = validateMessageRequest({});
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('rejects unknown actions', () => {
      const result = validateMessageRequest({ action: 'unknownAction' });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('Unknown action'))).toBe(true);
    });

    it('rejects setSnoozedTabs, which would save storage without item validation', () => {
      const result = validateMessageRequest({ action: 'setSnoozedTabs', data: { tabCount: 0 } });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('Unknown action'))).toBe(true);
    });

    it('validates snooze requires tab and popTime', () => {
      const result = validateMessageRequest({ action: MESSAGE_ACTIONS.SNOOZE });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('tab'))).toBe(true);
      expect(result.errors.some(e => e.includes('popTime'))).toBe(true);
    });

    it.each([NaN, Infinity, -1, 1.5])('rejects snooze with non-storable popTime %p', (popTime) => {
      const result = validateMessageRequest({
        action: MESSAGE_ACTIONS.SNOOZE,
        tab: { url: 'https://example.com' },
        popTime,
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('popTime'))).toBe(true);
    });

    it('accepts valid snooze request', () => {
      const request = {
        action: MESSAGE_ACTIONS.SNOOZE,
        tab: { url: 'https://example.com' },
        popTime: 123456789,
      };
      const result = validateMessageRequest(request);
      expect(result.valid).toBe(true);
    });

    it('rejects snooze with an invalid repeat and accepts a valid one', () => {
      const base = { action: MESSAGE_ACTIONS.SNOOZE, tab: { url: 'https://example.com' }, popTime: 123456789 };
      const bad = validateMessageRequest({ ...base, repeat: { days: [], minute: 0 } });
      expect(bad.valid).toBe(false);
      expect(bad.errors.some(e => e.includes('repeat'))).toBe(true);
      expect(validateMessageRequest({ ...base, repeat: { days: [1], minute: 540 } }).valid).toBe(true);
    });

    it.each([undefined, NaN, -1, 1.5])('rejects restoreWindowGroup without a valid popTime (%p)', (popTime) => {
      const result = validateMessageRequest({ action: MESSAGE_ACTIONS.RESTORE_WINDOW_GROUP, groupId: 'g', popTime });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('popTime'))).toBe(true);
    });

    it.each([
      ['missing', {}],
      ['empty', { ids: [] }],
      ['not strings', { ids: [1] }],
      ['not an array', { ids: 'a' }],
    ])('rejects stopRepeating with ids %s', (_label, payload) => {
      const result = validateMessageRequest({ action: MESSAGE_ACTIONS.STOP_REPEATING, ...payload });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('ids'))).toBe(true);
    });

    it('validates removeWindowGroup requires groupId', () => {
      const result = validateMessageRequest({ action: MESSAGE_ACTIONS.REMOVE_WINDOW_GROUP });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('groupId'))).toBe(true);
    });

    it('validates importTabs requires data object', () => {
      const result = validateMessageRequest({ action: MESSAGE_ACTIONS.IMPORT_TABS });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('data'))).toBe(true);
    });

    it('accepts valid importTabs request', () => {
      const request = {
        action: MESSAGE_ACTIONS.IMPORT_TABS,
        data: { version: 2, items: {}, schedule: {} },
      };
      const result = validateMessageRequest(request);
      expect(result.valid).toBe(true);
    });

    it.each([
      ['missing', {}],
      ['not an array', { items: { id: 'tab-1' } }],
      ['empty', { items: [] }],
    ])('rejects reinsertSnoozedItems with items %s', (_label, payload) => {
      const result = validateMessageRequest({ action: MESSAGE_ACTIONS.REINSERT_SNOOZED_ITEMS, ...payload });
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('items'))).toBe(true);
    });

    it('accepts reinsertSnoozedItems with a non-empty items array', () => {
      const result = validateMessageRequest({
        action: MESSAGE_ACTIONS.REINSERT_SNOOZED_ITEMS,
        items: [{ id: 'tab-1', url: 'https://example.com', creationTime: 0, popTime: 0 }],
      });
      expect(result.valid).toBe(true);
    });

    it('validates exportTabs requires no additional properties', () => {
      const request = { action: MESSAGE_ACTIONS.EXPORT_TABS };
      const result = validateMessageRequest(request);
      expect(result.valid).toBe(true);
    });
  });

  describe('createMessage', () => {
    it('creates valid message for simple action', () => {
      const message = createMessage(MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2);
      expect(message).toEqual({ action: MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2 });
    });

    it('creates valid message with payload', () => {
      const message = createMessage(MESSAGE_ACTIONS.SNOOZE, {
        tab: { url: 'https://example.com' },
        popTime: 123456789,
      });
      expect(message.action).toBe(MESSAGE_ACTIONS.SNOOZE);
      expect((message as unknown as { tab: unknown }).tab).toEqual({ url: 'https://example.com' });
      expect((message as unknown as { popTime: number }).popTime).toBe(123456789);
    });

    it('throws error for invalid message', () => {
      expect(() => {
        createMessage(MESSAGE_ACTIONS.SNOOZE); // Missing required fields
      }).toThrow('Invalid message');
    });
  });

  describe('MESSAGE_HANDLERS', () => {
    it('has handlers for all actions', () => {
      const actions = Object.values(MESSAGE_ACTIONS);
      actions.forEach(action => {
        expect(MESSAGE_HANDLERS).toHaveProperty(action);
        expect(typeof MESSAGE_HANDLERS[action as MessageAction]).toBe('function');
      });
    });

    it('getSnoozedTabsV2 handler calls getSnoozedTabsV2', async () => {
      const mockV2Data = {
        version: 2 as const,
        items: { 'tab-1': { id: 'tab-1', url: 'https://example.com', creationTime: 0, popTime: 0 } },
        schedule: { '1234567890': ['tab-1'] },
      };
      const mockService = {
        getSnoozedTabsV2: vi.fn().mockResolvedValue(mockV2Data),
      };

      const request = { action: MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2 };
      const result = await MESSAGE_HANDLERS[MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2](request, mockService as never);

      expect(mockService.getSnoozedTabsV2).toHaveBeenCalled();
      expect(result).toEqual(mockV2Data);
    });

    it('snooze handler calls snooze with correct params', async () => {
      const mockService = {
        snooze: vi.fn().mockResolvedValue(undefined),
      };

      const request = {
        action: MESSAGE_ACTIONS.SNOOZE,
        tab: { url: 'https://example.com' },
        popTime: 123456789,
        groupId: 'group-1',
      };

      const result = await MESSAGE_HANDLERS[MESSAGE_ACTIONS.SNOOZE](request as never, mockService as never);

      expect(mockService.snooze).toHaveBeenCalledWith(
        { url: 'https://example.com' },
        123456789,
        'group-1',
        undefined
      );
      expect(result).toEqual({ success: true });
    });

    it('snooze handler forwards repeat', async () => {
      const mockService = { snooze: vi.fn().mockResolvedValue(undefined) };
      const repeat = { days: [1, 2, 3, 4, 5], minute: 540 };
      await dispatchMessage(
        { action: MESSAGE_ACTIONS.SNOOZE, tab: { url: 'https://example.com' }, popTime: 123456789, repeat } as never,
        mockService as never
      );
      expect(mockService.snooze).toHaveBeenCalledWith({ url: 'https://example.com' }, 123456789, undefined, repeat);
    });

    it('restoreWindowGroup and stopRepeating reach their services', async () => {
      const mockService = {
        restoreWindowGroup: vi.fn().mockResolvedValue(undefined),
        stopRepeating: vi.fn().mockResolvedValue(undefined),
      };
      await expect(dispatchMessage({ action: MESSAGE_ACTIONS.RESTORE_WINDOW_GROUP, groupId: 'g', popTime: 5 } as never, mockService as never))
        .resolves.toEqual({ success: true });
      expect(mockService.restoreWindowGroup).toHaveBeenCalledWith('g', 5);
      await expect(dispatchMessage({ action: MESSAGE_ACTIONS.STOP_REPEATING, ids: ['a', 'b'] } as never, mockService as never))
        .resolves.toEqual({ success: true });
      expect(mockService.stopRepeating).toHaveBeenCalledWith(['a', 'b']);
    });

    const tab = { id: 't1', url: 'https://example.com', creationTime: 1, popTime: 2 };
    it.each([
      [MESSAGE_ACTIONS.REMOVE_SNOOZED_TAB, { tab }, 'removeSnoozedTabWrapper', [tab]],
      [MESSAGE_ACTIONS.REMOVE_WINDOW_GROUP, { groupId: 'g' }, 'removeWindowGroup', ['g']],
    ])('%s reaches its service', async (action, payload, service, args) => {
      const mockService = { [service]: vi.fn().mockResolvedValue(undefined) };
      await expect(dispatchMessage({ action, ...payload } as never, mockService as never))
        .resolves.toEqual({ success: true });
      expect(mockService[service]).toHaveBeenCalledWith(...args);
    });

    it.each([
      [MESSAGE_ACTIONS.REMOVE_SNOOZED_TAB, {}, /requires tab/],
      [MESSAGE_ACTIONS.RESTORE_WINDOW_GROUP, { popTime: 5 }, /requires groupId/],
      [MESSAGE_ACTIONS.RESTORE_WINDOW_GROUP, { groupId: 7, popTime: 5 }, /requires groupId/],
    ])('%s without its required field %o is rejected before any service runs', async (action, payload, message) => {
      const mockService = { removeSnoozedTabWrapper: vi.fn(), restoreWindowGroup: vi.fn() };
      await expect(dispatchMessage({ action, ...payload } as never, mockService as never)).rejects.toThrow(message);
      expect(mockService.removeSnoozedTabWrapper).not.toHaveBeenCalled();
      expect(mockService.restoreWindowGroup).not.toHaveBeenCalled();
    });

    it('snooze handler throws error when tab has no URL', async () => {
      const mockService = {
        snooze: vi.fn().mockResolvedValue(undefined),
      };

      const request = {
        action: MESSAGE_ACTIONS.SNOOZE,
        tab: { title: 'No URL Tab' }, // Missing url
        popTime: 123456789,
      };

      await expect(
        MESSAGE_HANDLERS[MESSAGE_ACTIONS.SNOOZE](request as never, mockService as never)
      ).rejects.toThrow('Cannot snooze a tab without a URL');

      expect(mockService.snooze).not.toHaveBeenCalled();
    });

    it('importTabs handler calls importTabs with data and the dry-run flag', async () => {
      const mockResult = { success: true, addedCount: 5 };
      const mockService = {
        importTabs: vi.fn().mockResolvedValue(mockResult),
      };

      const importData = { version: 2, items: {}, schedule: {} };
      const request = {
        action: MESSAGE_ACTIONS.IMPORT_TABS,
        data: importData,
        dryRun: true,
      };

      const result = await MESSAGE_HANDLERS[MESSAGE_ACTIONS.IMPORT_TABS](request as never, mockService as never);

      expect(mockService.importTabs).toHaveBeenCalledWith(importData, { dryRun: true });
      expect(result).toEqual(mockResult);

      // Only a literal true is a dry run: anything else is the real import
      await MESSAGE_HANDLERS[MESSAGE_ACTIONS.IMPORT_TABS]({ action: MESSAGE_ACTIONS.IMPORT_TABS, data: importData, dryRun: 'true' } as never, mockService as never);
      await MESSAGE_HANDLERS[MESSAGE_ACTIONS.IMPORT_TABS]({ action: MESSAGE_ACTIONS.IMPORT_TABS, data: importData } as never, mockService as never);
      expect(mockService.importTabs).toHaveBeenNthCalledWith(2, importData, { dryRun: false });
      expect(mockService.importTabs).toHaveBeenNthCalledWith(3, importData, { dryRun: false });
    });

    it('exportTabs handler calls getExportData', async () => {
      const mockV2Data = {
        version: 2 as const,
        items: { 'tab-1': { id: 'tab-1', url: 'https://example.com', creationTime: 0, popTime: 0 } },
        schedule: { '1234567890': ['tab-1'] },
      };
      const mockService = {
        getExportData: vi.fn().mockResolvedValue(mockV2Data),
      };

      const request = { action: MESSAGE_ACTIONS.EXPORT_TABS };
      const result = await MESSAGE_HANDLERS[MESSAGE_ACTIONS.EXPORT_TABS](request, mockService as never);

      expect(mockService.getExportData).toHaveBeenCalled();
      expect(result).toEqual(mockV2Data);
    });
  });

  describe('reinsertSnoozedItems handler', () => {
    it('passes the items to reinsertSnoozedItems', async () => {
      const items = [{ id: 'tab-1', url: 'https://example.com', creationTime: 0, popTime: 0, groupId: 'g1' }];
      const mockService = { reinsertSnoozedItems: vi.fn().mockResolvedValue(undefined) };

      const result = await dispatchMessage(
        { action: MESSAGE_ACTIONS.REINSERT_SNOOZED_ITEMS, items },
        mockService as never
      );

      expect(mockService.reinsertSnoozedItems).toHaveBeenCalledWith(items);
      expect(result).toEqual({ success: true });
    });

    it('routes Delete All to clearAllSnoozedTabs', async () => {
      const mockService = { clearAllSnoozedTabs: vi.fn().mockResolvedValue(undefined) };

      const result = await dispatchMessage({ action: MESSAGE_ACTIONS.CLEAR_ALL_SNOOZED_TABS }, mockService as never);

      expect(mockService.clearAllSnoozedTabs).toHaveBeenCalledOnce();
      expect(result).toEqual({ success: true });
    });

    it('propagates a reinsert failure so the page can report it', async () => {
      const mockService = { reinsertSnoozedItems: vi.fn().mockRejectedValue(new Error('quota')) };

      await expect(dispatchMessage(
        { action: MESSAGE_ACTIONS.REINSERT_SNOOZED_ITEMS, items: [{ id: 'tab-1', url: 'https://example.com', creationTime: 0, popTime: 0 }] },
        mockService as never
      )).rejects.toThrow('quota');
    });
  });

  describe('dispatchMessage', () => {
    it('dispatches message to correct handler', async () => {
      const mockV2Data = {
        version: 2 as const,
        items: { 'tab-1': { id: 'tab-1', url: 'https://example.com', creationTime: 0, popTime: 0 } },
        schedule: { '1234567890': ['tab-1'] },
      };
      const mockService = {
        getSnoozedTabsV2: vi.fn().mockResolvedValue(mockV2Data),
      };

      const request = { action: MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2 };
      const result = await dispatchMessage(request, mockService as never);

      expect(result).toEqual(mockV2Data);
      expect(mockService.getSnoozedTabsV2).toHaveBeenCalled();
    });

    it('dispatches setSettings to the handler with payload', async () => {
      const mockService = {
        setSettings: vi.fn().mockResolvedValue(undefined),
      };

      const payload = { 'start-day': '9:00 AM', timezone: 'UTC' };
      const request = { action: MESSAGE_ACTIONS.SET_SETTINGS, data: payload };

      const result = await dispatchMessage(request as never, mockService as never);

      expect(mockService.setSettings).toHaveBeenCalledWith(payload);
      expect(result).toEqual({ success: true });
    });

    it('dispatches resetShortcuts and replies with the Undo token', async () => {
      const mockService = { resetShortcuts: vi.fn().mockResolvedValue('tok') };

      const result = await dispatchMessage({ action: MESSAGE_ACTIONS.RESET_SHORTCUTS } as never, mockService as never);

      expect(result).toEqual({ success: true, token: 'tok' });
    });

    it('rejects restoreShortcuts without a token', async () => {
      const restoreShortcuts = vi.fn();
      const request = { action: MESSAGE_ACTIONS.RESTORE_SHORTCUTS, token: '' };

      await expect(dispatchMessage(request as never, { restoreShortcuts } as never)).rejects.toThrow(/restoreShortcuts requires a token/);
      expect(restoreShortcuts).not.toHaveBeenCalled();
    });

    it('dispatches restoreShortcuts to the handler with the token', async () => {
      const mockService = { restoreShortcuts: vi.fn().mockResolvedValue(undefined) };
      const request = { action: MESSAGE_ACTIONS.RESTORE_SHORTCUTS, token: 'tok' };

      const result = await dispatchMessage(request as never, mockService as never);

      expect(mockService.restoreShortcuts).toHaveBeenCalledWith('tok');
      expect(result).toEqual({ success: true });
    });

    it('throws error for invalid request', async () => {
      await expect(
        dispatchMessage({ action: 'invalid' } as never, {} as never)
      ).rejects.toThrow('Unknown action');
    });

    it('throws error for missing handler', async () => {
      // Temporarily remove a handler
      const originalHandler = MESSAGE_HANDLERS[MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2];
      delete (MESSAGE_HANDLERS as Record<string, unknown>)[MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2];

      await expect(
        dispatchMessage({ action: MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2 } as never, {} as never)
      ).rejects.toThrow('No handler registered');

      // Restore handler
      MESSAGE_HANDLERS[MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2] = originalHandler;
    });
  });

  describe('sendMessage', () => {
    beforeEach(() => {
      vi.clearAllMocks();
      globalThis.chrome = {
        runtime: {
          sendMessage: vi.fn(),
          lastError: null,
        },
      } as unknown as typeof chrome;
    });

    it('sends message and resolves with response', async () => {
      const mockResponse = { version: 2, items: {}, schedule: {} };
      (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: unknown, callback: (response: unknown) => void) => {
        callback(mockResponse);
      });

      const result = await sendMessage(MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2);

      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2 },
        expect.any(Function)
      );
      expect(result).toEqual(mockResponse);
    });

    it('rejects on chrome.runtime.lastError', async () => {
      (chrome.runtime as unknown as { lastError: { message: string } | null }).lastError = { message: 'Connection error' };
      (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: unknown, callback: (response: unknown) => void) => {
        callback(null);
      });

      await expect(
        sendMessage(MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2)
      ).rejects.toThrow('Connection error');

      (chrome.runtime as unknown as { lastError: { message: string } | null }).lastError = null;
    });

    it('rejects on error response', async () => {
      (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: unknown, callback: (response: unknown) => void) => {
        callback({ error: 'Unknown action' });
      });

      await expect(
        sendMessage(MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2)
      ).rejects.toThrow('Unknown action');
    });

    it('sends message with payload', async () => {
      (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockImplementation((msg: unknown, callback: (response: unknown) => void) => {
        callback({ success: true });
      });

      await sendMessage(MESSAGE_ACTIONS.SNOOZE, {
        tab: { url: 'https://example.com' },
        popTime: 123456789,
      });

      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        {
          action: MESSAGE_ACTIONS.SNOOZE,
          tab: { url: 'https://example.com' },
          popTime: 123456789,
        },
        expect.any(Function)
      );
    });
  });
});
