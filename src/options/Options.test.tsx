import { render, screen, waitFor, act, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SnoozedTabsResponse } from '@/types';
import { toast } from 'sonner';
import userEvent from '@testing-library/user-event';

// Access globalThis with a type that allows mock assignments
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testGlobals = globalThis as any;

// getSettings mock is no longer needed as we mock sendMessage
// vi.mock('@/utils/timeUtils', () => ({
//   getSettings: vi.fn().mockResolvedValue({
//     'start-day': '8:00 AM',
//     timezone: 'UTC',
//   }),
// }));

vi.mock('@/utils/StorageService', () => ({
  StorageService: {
    readJsonFile: vi.fn(),
    downloadAsJson: vi.fn(),
    // Legacy aliases (kept for backward compatibility)
    parseImportFile: vi.fn(),
    exportTabs: vi.fn(),
  },
}));

vi.mock('./TimeSettings', () => ({
  default: ({ settings = {}, updateSetting = () => {} }: { settings?: Record<string, unknown>; updateSetting?: (key: string, value: string) => void }) => (
    <button
      data-testid="test-update-setting"
      onClick={() => updateSetting('start-day', '9:00 AM')}
    >
      Start day: {String(settings['start-day'])}
    </button>
  ),
}));
vi.mock('./GlobalShortcutSettings', () => ({
  default: ({ extensionShortcut }: { extensionShortcut: string | null }) => (
    <output aria-label="Global shortcut">{extensionShortcut ?? 'Not set'}</output>
  ),
}));
vi.mock('./SnoozeActionSettings', () => ({
  default: () => null,
}));
vi.mock('./AppearanceSettings', () => ({
  default: () => null,
}));

import { StorageService } from '@/utils/StorageService';
import Options from './Options';
import { OptionsErrorBoundary } from './OptionsErrorBoundary';

describe('Options', () => {
  // V2 format data
  const snoozedDataV2: SnoozedTabsResponse = {
    version: 2,
    items: {
      'tab-1': {
        id: 'tab-1',
        url: 'https://example.com',
        title: 'Example Tab',
        favicon: '',
        creationTime: 123,
        popTime: 1704100000000,
      },
    },
    schedule: {
      '1704100000000': ['tab-1'],
    },
  };

  let onChangedListener: ((changes: Record<string, { newValue?: unknown }>, areaName: string) => void) | undefined;
  let currentSnoozedData: SnoozedTabsResponse | { error: string };

  beforeEach(() => {
    vi.clearAllMocks();
    // Picking a tab writes the hash, so a test that opened Settings would leave the next on it
    window.history.replaceState(null, '', window.location.pathname);
    currentSnoozedData = snoozedDataV2;
    onChangedListener = undefined;
    act(() => { toast.dismiss(); }); // toasts would leak into the next test

    testGlobals.chrome.storage.local.get.mockImplementation((keys: string | string[] | null, callback?: (items: Record<string, unknown>) => void) => {
      const res: Record<string, unknown> = {};
      if (Array.isArray(keys)) {
        if (keys.includes('sizeWarningActive')) res.sizeWarningActive = false;
      } else if (keys === 'sizeWarningActive') {
        res.sizeWarningActive = false;
      }
      if (callback) callback(res);
      return Promise.resolve(res);
    });

    testGlobals.chrome.storage.onChanged = {
      addListener: vi.fn((listener) => {
        onChangedListener = listener;
      }),
      removeListener: vi.fn(),
    };

    testGlobals.chrome.commands = {
      getAll: vi.fn((callback) => callback([])),
    };

    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string; data?: unknown }, callback?: (response: unknown) => void) => {
      if (message.action === 'getSnoozedTabsV2') {
        if (callback) callback(currentSnoozedData);
        return;
      }
      if (message.action === 'getSettings') {
        if (callback) callback({
          'start-day': '8:00 AM',
          timezone: 'UTC'
        });
        return;
      }
      if (callback) callback(undefined);
    });
  });

  it('requests snoozed tabs via runtime message and renders them', async () => {
    render(<Options />);

    await waitFor(() => {
      expect(screen.getByText('Example Tab')).toBeInTheDocument();
    });

    expect(testGlobals.chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'getSnoozedTabsV2' }),
      expect.any(Function)
    );
  });

  it('refreshes snoozed tabs when snoooze_v2 changes', async () => {
    render(<Options />);

    await waitFor(() => {
      expect(screen.getByText('Example Tab')).toBeInTheDocument();
    });
    expect(onChangedListener).toBeTypeOf('function');

    currentSnoozedData = {
      version: 2,
      items: {
        'tab-2': {
          id: 'tab-2',
          url: 'https://example.com/next',
          title: 'Next Tab',
          favicon: '',
          creationTime: 124,
          popTime: 1704200000000,
        },
      },
      schedule: {
        '1704200000000': ['tab-2'],
      },
    } as SnoozedTabsResponse;

    act(() => {
      onChangedListener?.(
        { snoooze_v2: { newValue: { items: {}, schedule: {} } } },
        'local'
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Next Tab')).toBeInTheDocument();
    });
  });

  it('imports data via background importTabs after confirmation', async () => {
    const importedDataV2 = {
      version: 2,
      items: {
        'imported-1': {
          id: 'imported-1',
          url: 'https://example.com/imported',
          title: 'Imported Tab',
          favicon: '',
          creationTime: 125,
          popTime: 1704300000000,
        },
      },
      schedule: {
        '1704300000000': ['imported-1'],
      },
    };

    vi.mocked(StorageService.readJsonFile).mockResolvedValue(importedDataV2);

    // Mock importTabs response
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string; data?: unknown }, callback?: (response: unknown) => void) => {
      if (message.action === 'getSnoozedTabsV2') {
        if (callback) callback(currentSnoozedData);
        return;
      }
      if (message.action === 'importTabs') {
        const dryRun = (message as { dryRun?: boolean }).dryRun;
        if (callback) callback(dryRun ? { success: true, addedCount: 1, dueCount: 1 } : { success: true, addedCount: 1 });
        return;
      }
      if (message.action === 'getSettings') {
        if (callback) callback({ 'start-day': '8:00 AM', timezone: 'UTC' });
        return;
      }
      if (callback) callback(undefined);
    });

    const { container } = render(<Options />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['{}'], 'import.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } });
    });

    // The dialog states the counts from the dry run
    expect(await screen.findByText('Add 1 tab to your snoozed tabs?')).toBeInTheDocument();
    expect(screen.getByText('1 of them are already due and will open within a minute.')).toBeInTheDocument();
    expect(fileInput.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() => {
      // Should call importTabs message (not setSnoozedTabs)
      expect(testGlobals.chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'importTabs', data: importedDataV2 },
        expect.any(Function)
      );
    });

    expect(await screen.findByText('Imported 1 tab')).toBeInTheDocument();
  });

  it('imports nothing when the import dialog is cancelled', async () => {
    const importedDataV2 = {
      version: 2,
      items: { 'imported-1': { id: 'imported-1', url: 'https://example.com', title: 'Test', popTime: 123 } },
      schedule: {},
    };

    vi.mocked(StorageService.readJsonFile).mockResolvedValue(importedDataV2);
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'importTabs') {
        if (callback) callback({ success: true, addedCount: 2, dueCount: 0 });
        return;
      }
      if (message.action === 'getSnoozedTabsV2') {
        if (callback) callback(currentSnoozedData);
        return;
      }
      if (callback) callback(undefined);
    });

    const { container } = render(<Options />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['{}'], 'import.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } });
    });

    // No tab is due yet, so the dialog has no "open within a minute" note
    expect(await screen.findByText('Add 2 tabs to your snoozed tabs?')).toBeInTheDocument();
    expect(screen.queryByText(/already due/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Add 2 tabs to your snoozed tabs?')).not.toBeInTheDocument());

    // Only the dry run was sent: nothing is imported
    expect(testGlobals.chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
      { action: 'importTabs', data: importedDataV2 },
      expect.any(Function)
    );

    // File input should be cleared
    expect(fileInput.value).toBe('');
  });

  it('says there is nothing to import when the dry run finds no tabs, without a dialog', async () => {
    vi.mocked(StorageService.readJsonFile).mockResolvedValue({ version: 2, items: {}, schedule: {} });
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'importTabs') {
        if (callback) callback({ success: true, addedCount: 0, dueCount: 0 });
        return;
      }
      if (message.action === 'getSnoozedTabsV2') {
        if (callback) callback(currentSnoozedData);
        return;
      }
      if (callback) callback(undefined);
    });

    const { container } = render(<Options />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [new File(['{}'], 'import.json', { type: 'application/json' })] } });
    });

    expect(await screen.findByText('No tabs to import.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(testGlobals.chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
      { action: 'importTabs', data: { version: 2, items: {}, schedule: {} } },
      expect.any(Function)
    );
    expect(fileInput.value).toBe('');
  });

  it('handles error response for snoozed tabs and shows empty state', async () => {
    currentSnoozedData = { error: 'failed' } as unknown as typeof snoozedDataV2;
    render(<Options />);

    await waitFor(() => {
      expect(screen.getByText('No snoozed tabs.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Delete All')).not.toBeInTheDocument();
  });

  it('filters snoozed tabs by search and clears the query', async () => {
    render(<Options />);

    await waitFor(() => {
      expect(screen.getByText('Example Tab')).toBeInTheDocument();
    });

    const searchInput = screen.getByRole('textbox', { name: 'Search snoozed tabs' });
    fireEvent.change(searchInput, { target: { value: 'nomatch' } });
    expect(screen.queryByText('Example Tab')).not.toBeInTheDocument();

    fireEvent.click(within(searchInput.parentElement!).getByRole('button', { name: 'Clear search' }));

    await waitFor(() => {
      expect(screen.getByText('Example Tab')).toBeInTheDocument();
    });
  });

  it('tells a search with no matches apart from having no snoozed tabs, and Clear brings the list back', async () => {
    render(<Options />);
    await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: 'nomatch' } });

    expect(screen.getByText('No tabs match "nomatch".')).toBeInTheDocument();
    expect(screen.queryByText('No snoozed tabs.')).not.toBeInTheDocument();

    // The empty state's text button (the input's icon button has the same name)
    fireEvent.click(screen.getByText('Clear search'));

    expect(screen.getByText('Example Tab')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search tabs...')).toHaveValue('');
  });

  it('says there are no snoozed tabs, not "no matches", when nothing is snoozed', async () => {
    currentSnoozedData = { version: 2, items: {}, schedule: {} };
    render(<Options />);

    await waitFor(() => expect(screen.getByText('No snoozed tabs.')).toBeInTheDocument());
    expect(screen.queryByText(/No tabs match/)).not.toBeInTheDocument();
  });

  it('shows the total in the heading, and how many match while searching', async () => {
    currentSnoozedData = {
      version: 2,
      items: {
        ...snoozedDataV2.items,
        'tab-2': { ...snoozedDataV2.items['tab-1'], id: 'tab-2', url: 'https://other.org', title: 'Other' },
      },
      schedule: { '1704100000000': ['tab-1', 'tab-2'] },
    };
    render(<Options />);

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Snoozed · 2' })).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: 'example' } });

    expect(screen.getByRole('heading', { name: 'Snoozed · 1 of 2' })).toBeInTheDocument();
  });

  it('focuses search on "/" from outside a text field, and Esc in search clears it', async () => {
    render(<Options />);
    await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());
    const searchInput = screen.getByPlaceholderText('Search tabs...');
    searchInput.blur();

    fireEvent.keyDown(document.body, { key: '/' });
    expect(searchInput).toHaveFocus();

    fireEvent.change(searchInput, { target: { value: 'nomatch' } });
    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect(searchInput).toHaveValue('');
  });

  it('leaves the query alone when Esc only cancels an IME composition', async () => {
    render(<Options />);
    await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());
    const searchInput = screen.getByPlaceholderText('Search tabs...');

    fireEvent.change(searchInput, { target: { value: 'google しごと' } });
    fireEvent.keyDown(searchInput, { key: 'Escape', isComposing: true });

    expect(searchInput).toHaveValue('google しごと');
  });

  it.each([['metaKey'], ['ctrlKey'], ['altKey']])('leaves "/" with %s to the browser', async (modifier) => {
    render(<Options />);
    await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());
    const searchInput = screen.getByPlaceholderText('Search tabs...');
    searchInput.blur();

    const notPrevented = fireEvent.keyDown(document.body, { key: '/', [modifier]: true });

    expect(notPrevented).toBe(true);
    expect(searchInput).not.toHaveFocus();
  });

  it('does not take "/" on the Settings tab', async () => {
    render(<Options />);
    await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());

    fireEvent.mouseDown(screen.getByRole('tab', { name: /Settings/ }), { button: 0 });
    await waitFor(() => expect(screen.queryByPlaceholderText('Search tabs...')).not.toBeInTheDocument());

    expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(true);
  });

  it('types "/" into a text field instead of jumping to search', async () => {
    render(<Options />);
    await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());
    const searchInput = screen.getByPlaceholderText('Search tabs...');
    const other = document.createElement('input');
    document.body.appendChild(other);
    other.focus();

    const notPrevented = fireEvent.keyDown(other, { key: '/' });

    expect(notPrevented).toBe(true);
    expect(other).toHaveFocus();
    expect(searchInput).not.toHaveFocus();
    other.remove();
  });

  it('moves focus to the selected tab when the review prompt is dismissed', async () => {
    const getLocal = testGlobals.chrome.storage.local.get.getMockImplementation();
    testGlobals.chrome.storage.local.get.mockImplementation((keys: string | string[] | null) =>
      keys === 'reviewPrompt' ? Promise.resolve({ reviewPrompt: 10 }) : getLocal(keys));
    render(<Options />);

    const dismiss = await screen.findByRole('button', { name: /dismiss rating request/i });
    dismiss.focus();
    fireEvent.click(dismiss);

    await waitFor(() => {
      expect(screen.queryByRole('group', { name: /how's snooooze working/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: /snoozed/i })).toHaveFocus();
  });

  it('shows size warning alert from storage changes', async () => {
    render(<Options />);
    expect(onChangedListener).toBeTypeOf('function');

    act(() => {
      onChangedListener?.(
        { sizeWarningActive: { newValue: true } },
        'local'
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Storage is almost full')).toBeInTheDocument();
    });
  });

  it('clears all tabs only when confirmed in the dialog', async () => {
    render(<Options />);

    fireEvent.click(await screen.findByText('Delete All'));
    expect(await screen.findByText('Delete 1 snoozed tab?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(testGlobals.chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'clearAllSnoozedTabs' }),
      expect.any(Function)
    );

    fireEvent.click(screen.getByText('Delete All'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete All' }));
    await waitFor(() => expect(testGlobals.chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'clearAllSnoozedTabs' }),
      expect.any(Function)
    ));
  });

  it('shows the count in the Delete All dialog', async () => {
    currentSnoozedData = {
      ...snoozedDataV2,
      items: {
        ...snoozedDataV2.items,
        'tab-2': { ...snoozedDataV2.items['tab-1'], id: 'tab-2' },
      },
      schedule: { '1704100000000': ['tab-1', 'tab-2'] },
    };
    render(<Options />);

    fireEvent.click(await screen.findByText('Delete All'));
    expect(await screen.findByText('Delete all 2 snoozed tabs?')).toBeInTheDocument();
  });

  it('shows a toast on export failure', async () => {
    // Mock exportTabs message to return data, but downloadAsJson to throw
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string; data?: unknown }, callback?: (response: unknown) => void) => {
      if (message.action === 'getSnoozedTabsV2') {
        if (callback) callback(currentSnoozedData);
        return;
      }
      if (message.action === 'exportTabs') {
        if (callback) callback(snoozedDataV2);
        return;
      }
      if (message.action === 'getSettings') {
        if (callback) callback({ 'start-day': '8:00 AM', timezone: 'UTC' });
        return;
      }
      if (callback) callback(undefined);
    });

    vi.mocked(StorageService.downloadAsJson).mockImplementation(() => {
      throw new Error('Export failed');
    });

    render(<Options />);

    await waitFor(() => {
      expect(screen.getByText('Export')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByText('Export'));
    });

    expect(await screen.findByText('Export failed')).toBeInTheDocument();
  });

  it('says there is nothing to export when no tabs are stored', async () => {
    const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'exportTabs') {
        callback?.({ version: 2, items: {}, schedule: {} });
        return;
      }
      baseImpl(message, callback);
    });

    render(<Options />);
    fireEvent.click(await screen.findByText('Export'));

    expect(await screen.findByText('No tabs to export.')).toBeInTheDocument();
    expect(StorageService.downloadAsJson).not.toHaveBeenCalled();
  });

  it('shows error when readJsonFile fails to parse', async () => {
    vi.mocked(StorageService.readJsonFile).mockRejectedValue(
      new Error('Invalid JSON file')
    );
    const { container } = render(<Options />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['{}'], 'import.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } });
    });

    expect(await screen.findByText('Failed to import: Invalid JSON file')).toBeInTheDocument();
  });

  it('shows error when background importTabs fails', async () => {
    const importData = {
      version: 2,
      items: { 'tab-1': { id: 'tab-1', url: 'https://example.com', title: 'Test', popTime: 123 } },
      schedule: {},
    };
    vi.mocked(StorageService.readJsonFile).mockResolvedValue(importData);

    // Mock importTabs to return failure (without top-level 'error' to avoid sendMessage rejection)
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string; data?: unknown }, callback?: (response: unknown) => void) => {
      if (message.action === 'getSnoozedTabsV2') {
        if (callback) callback(currentSnoozedData);
        return;
      }
      if (message.action === 'importTabs') {
        // Return failure result - sendMessage will resolve with this (not reject)
        // because the error is in result.error not response.error at top level
        if (callback) callback({ success: false, error: 'Invalid data structure' });
        return;
      }
      if (message.action === 'getSettings') {
        if (callback) callback({ 'start-day': '8:00 AM', timezone: 'UTC' });
        return;
      }
      if (callback) callback(undefined);
    });

    const { container } = render(<Options />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    const file = new File(['{}'], 'import.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } });
    });

    // sendMessage sees response.error and rejects, so catch block handles it
    expect(await screen.findByText('Failed to import: Invalid data structure')).toBeInTheDocument();
    // The rejection comes from the dry run, so nothing is offered for confirmation
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says when the listed tabs are a recovery that could not be saved', async () => {
    currentSnoozedData = { ...snoozedDataV2, unsaved: true };

    render(<Options />);

    expect(await screen.findByText("Recovered tabs aren't saved")).toBeInTheDocument();
    expect(screen.getByText('Example Tab')).toBeInTheDocument();
  });

  it('shows no recovery notice for saved tabs', async () => {
    render(<Options />);

    await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());
    expect(screen.queryByText("Recovered tabs aren't saved")).not.toBeInTheDocument();
  });

  it('tells the user when a window group could not be restored', async () => {
    window.location.hash = '';
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const popTime = 1704100000000;
    currentSnoozedData = {
      version: 2,
      items: { g1: { id: 'g1', url: 'https://a.example.com', title: 'Alpha', creationTime: 1, popTime, groupId: 'grp' } },
      schedule: { [popTime]: ['g1'] },
    };
    const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'restoreWindowGroup') {
        callback?.({ error: 'Recovered tabs cannot be restored until they are saved' });
        return;
      }
      baseImpl(message, callback);
    });

    render(<Options />);
    fireEvent.click(await screen.findByText('Window Group 1'));

    expect(await screen.findByText("Couldn't restore window group")).toBeInTheDocument();
    act(() => { toast.dismiss(); });
    consoleError.mockRestore();
  });

  describe('repeating snoozes', () => {
    const popTime = 1704100000000;
    const weekdays = { days: [1, 2, 3, 4, 5], minute: 540 };
    const mixedGroup = (): SnoozedTabsResponse => ({
      version: 2,
      items: {
        g1: { id: 'g1', url: 'https://a.example.com', title: 'Alpha', creationTime: 1, popTime, groupId: 'grp', repeat: weekdays },
        g2: { id: 'g2', url: 'https://b.example.com', title: 'Beta', creationTime: 1, popTime, groupId: 'grp' },
      },
      schedule: { [popTime]: ['g1', 'g2'] },
    });

    it('labels a group from all stored members and stops the whole group, whatever the search shows', async () => {
      window.location.hash = '';
      currentSnoozedData = mixedGroup();
      const sendMessageSpy = vi.spyOn(testGlobals.chrome.runtime, 'sendMessage');

      render(<Options />);
      await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument());
      // Only the one-shot member matches, yet the label covers the group
      fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: 'Beta' } });
      await waitFor(() => expect(screen.queryByText('Alpha')).not.toBeInTheDocument());
      expect(screen.getByText('Some tabs repeat')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^Stop repeating Window Group 1, 2 tabs, / }));
      const stops = sendMessageSpy.mock.calls
        .map(([message]) => message as { action: string })
        .filter((message) => message.action === 'stopRepeating');
      expect(stops).toEqual([{ action: 'stopRepeating', ids: ['g1', 'g2'] }]);
    });

    it('labels a group whose members share a rule with that rule', async () => {
      window.location.hash = '';
      const data = mixedGroup();
      data.items.g2.repeat = weekdays;
      currentSnoozedData = data;

      render(<Options />);
      expect(await screen.findByText('Every weekday')).toBeInTheDocument();
    });

    it('tells the user when stopping the repeat fails', async () => {
      window.location.hash = '';
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      currentSnoozedData = mixedGroup();
      const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
      testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
        if (message.action === 'stopRepeating') {
          callback?.({ error: 'quota' });
          return;
        }
        baseImpl(message, callback);
      });

      render(<Options />);
      fireEvent.click(await screen.findByRole('button', { name: /^Stop repeating Window Group/ }));

      expect(await screen.findByText("Couldn't stop repeating")).toBeInTheDocument();
      act(() => { toast.dismiss(); });
      consoleError.mockRestore();
    });
  });

  it('shows and names a group by its full size when search hides some of its tabs, and restores that group', async () => {
    window.location.hash = '';
    const popTime = 1704100000000;
    currentSnoozedData = {
      version: 2,
      items: {
        a1: { id: 'a1', url: 'https://a.example.com', title: 'Alpha', creationTime: 1, popTime, groupId: 'constructor' },
        a2: { id: 'a2', url: 'https://b.example.com', title: 'Beta', creationTime: 1, popTime, groupId: 'constructor' },
        o1: { id: 'o1', url: 'https://c.example.com', title: 'Alpine', creationTime: 1, popTime, groupId: 'other' },
      },
      schedule: { [popTime]: ['a1', 'a2', 'o1'] },
    };
    const sendMessageSpy = vi.spyOn(testGlobals.chrome.runtime, 'sendMessage');

    render(<Options />);
    await waitFor(() => expect(screen.getByText('Beta')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: 'Alp' } });
    await waitFor(() => expect(screen.queryByText('Beta')).not.toBeInTheDocument());

    // Restore opens both tabs of the group, so the header says so. The group ID is any
    // string, including one that names an Object.prototype property.
    expect(screen.getByText('1 of 2 tabs')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Delete Window Group \d, 2 tabs, / })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Restore Window Group \d, 2 tabs, / }));
    const restores = sendMessageSpy.mock.calls
      .map(([message]) => message as { action: string; groupId?: string })
      .filter((message) => message.action === 'restoreWindowGroup');
    expect(restores).toEqual([expect.objectContaining({ groupId: 'constructor', popTime })]);
  });

  it('reloads the list after restoring a group', async () => {
    window.location.hash = '';
    const popTime = 1704100000000;
    currentSnoozedData = {
      version: 2,
      items: { g1: { id: 'g1', url: 'https://a.example.com', title: 'Alpha', creationTime: 1, popTime, groupId: 'grp' } },
      schedule: { [popTime]: ['g1'] },
    };
    // Hold the restore reply, so a reload sent before the restore finished would show
    let finishRestore: (() => void) | undefined;
    const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'restoreWindowGroup') {
        finishRestore = () => callback?.({ success: true });
        return;
      }
      baseImpl(message, callback);
    });
    const sendMessageSpy = vi.spyOn(testGlobals.chrome.runtime, 'sendMessage');
    const actions = () => sendMessageSpy.mock.calls.map(([message]) => (message as { action: string }).action);

    render(<Options />);
    await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument());
    sendMessageSpy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /^Restore Window Group/ }));
    await waitFor(() => expect(finishRestore).toBeDefined());
    await act(async () => {});
    expect(actions()).toEqual(['restoreWindowGroup']);

    currentSnoozedData = { version: 2, items: {}, schedule: {} };
    act(() => finishRestore!());

    await waitFor(() => expect(screen.queryByText('Alpha')).not.toBeInTheDocument());
    expect(actions()).toEqual(['restoreWindowGroup', 'getSnoozedTabsV2']);
  });

  it('restores a group at the earliest stored popTime, whatever the search shows', async () => {
    window.location.hash = '';
    const popTime = 1704100000000;
    currentSnoozedData = {
      version: 2,
      items: {
        g1: { id: 'g1', url: 'https://a.example.com', title: 'Beta', creationTime: 1, popTime, groupId: 'grp' },
        g2: { id: 'g2', url: 'https://b.example.com', title: 'Alpha', creationTime: 1, popTime: popTime + 3_600_000, groupId: 'grp' },
      },
      schedule: { [popTime]: ['g1'], [popTime + 3_600_000]: ['g2'] },
    };
    const sendMessageSpy = vi.spyOn(testGlobals.chrome.runtime, 'sendMessage');
    const restores = () => sendMessageSpy.mock.calls
      .map(([message]) => message as { action: string })
      .filter((message) => message.action === 'restoreWindowGroup');

    render(<Options />);
    await waitFor(() => expect(screen.getByText('Beta')).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /^Restore Window Group/ })[0]);
    fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: 'Alpha' } });
    await waitFor(() => expect(screen.queryByText('Beta')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^Restore Window Group/ }));

    expect(restores()).toEqual([
      expect.objectContaining({ groupId: 'grp', popTime }),
      expect.objectContaining({ groupId: 'grp', popTime }),
    ]);
  });

  it('numbers look-alike groups from the full list, so a search that hides their differences still tells them apart', async () => {
    window.location.hash = '';
    const popTime = 1704100000000;
    const tab = (id: string, title: string, groupId: string, at = popTime) =>
      ({ id, url: `https://${id}.example.com`, title, creationTime: 1, popTime: at, groupId });
    // An earlier window the search hides entirely, then two windows sent to the same time,
    // each with the same Inbox tab and one tab of its own. Unfiltered numbering:
    // early = 1, first = 2, second = 3 (by time, then storage order).
    currentSnoozedData = {
      version: 2,
      items: {
        z1: tab('z1', 'Calendar', 'early', popTime - 60_000),
        a1: tab('a1', 'Inbox', 'first'), a2: tab('a2', 'Docs', 'first'),
        b1: tab('b1', 'Inbox', 'second'), b2: tab('b2', 'Maps', 'second'),
      },
      schedule: { [popTime - 60_000]: ['z1'], [popTime]: ['a1', 'a2', 'b1', 'b2'] },
    };
    const sendMessageSpy = vi.spyOn(testGlobals.chrome.runtime, 'sendMessage');

    render(<Options />);
    await waitFor(() => expect(screen.getByText('Maps')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: 'Inbox' } });
    await waitFor(() => expect(screen.queryByText('Calendar')).not.toBeInTheDocument());

    // The survivors keep numbers 2 and 3; numbering the filtered list would make them 1 and 2
    expect(screen.queryByText('Window Group 1')).not.toBeInTheDocument();
    for (const n of [2, 3]) {
      expect(screen.getByText(`Window Group ${n}`)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: new RegExp(`^Restore Window Group ${n}, 2 tabs, `) })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: /^Delete Window Group 3, 2 tabs, / }));
    const removes = sendMessageSpy.mock.calls
      .map(([message]) => message as { action: string; groupId?: string })
      .filter((message) => message.action === 'removeWindowGroup');
    expect(removes).toEqual([expect.objectContaining({ groupId: 'second' })]);
    act(() => { toast.dismiss(); }); // its Undo toast would leak into the next test
  });

  it('deletes a group at once and its Undo puts back every tab of the group, even when search hides some', async () => {
    window.location.hash = '';
    const popTime = 1704100000000;
    currentSnoozedData = {
      version: 2,
      items: {
        g1: { id: 'g1', url: 'https://a.example.com', title: 'Alpha', creationTime: 1, popTime, groupId: 'grp' },
        g2: { id: 'g2', url: 'https://b.example.com', title: 'Beta', creationTime: 1, popTime, groupId: 'grp' },
      },
      schedule: { [popTime]: ['g1', 'g2'] },
    };
    const sendMessageSpy = vi.spyOn(testGlobals.chrome.runtime, 'sendMessage');

    render(<Options />);
    await waitFor(() => expect(screen.getByText('Alpha')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: 'Alpha' } });
    await waitFor(() => expect(screen.queryByText('Beta')).not.toBeInTheDocument());

    const clearGroupButton = screen.getAllByRole('button').find((btn) => btn.className.includes('h-8 w-8'));
    fireEvent.click(clearGroupButton!);

    expect(sendMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'removeWindowGroup', groupId: 'grp' }),
      expect.any(Function)
    );

    fireEvent.click(await screen.findByText('Undo'));

    const reinsert = sendMessageSpy.mock.calls
      .map(([message]) => message as { action: string; items?: { id: string }[] })
      .find((message) => message.action === 'reinsertSnoozedItems');
    expect(reinsert?.items?.map((item) => item.id).sort()).toEqual(['g1', 'g2']);
  });

  // The popup reuses an open options tab and switches it by hash, so the page follows later
  // hash changes and keeps the hash in step with the tab the user picks
  it('follows hash changes and keeps the hash on the selected tab', async () => {
    const user = userEvent.setup();
    window.location.hash = '';
    render(<Options />);
    await waitFor(() => expect(screen.getByRole('tab', { name: /Snoozed/ })).toHaveAttribute('aria-selected', 'true'));

    act(() => {
      window.location.hash = '#settings';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await waitFor(() => expect(screen.getByRole('tab', { name: /Settings/ })).toHaveAttribute('aria-selected', 'true'));

    await user.click(screen.getByRole('tab', { name: /Snoozed/ }));
    expect(window.location.hash).toBe('#snoozed-tabs');

    window.location.hash = '';
  });

  it('should use setSettings message API instead of direct chrome.storage.local.set', async () => {
    const localSetSpy = vi.spyOn(testGlobals.chrome.storage.local, 'set');
    const sendMessageSpy = vi.spyOn(testGlobals.chrome.runtime, 'sendMessage');

    // Set hash to open Settings tab by default
    window.location.hash = '#settings';

    render(<Options />);

    // Wait for test button to appear (Settings tab is active by default)
    await waitFor(() => {
      expect(screen.getByTestId('test-update-setting')).toBeInTheDocument();
    });

    // Clear previous sendMessage calls from initial load
    sendMessageSpy.mockClear();
    localSetSpy.mockClear();

    // Trigger updateSetting by clicking the test button
    fireEvent.click(screen.getByTestId('test-update-setting'));

    // Should call setSettings message
    expect(sendMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'setSettings',
        // Only the changed field, not the page's loaded (or empty) settings
        data: { 'start-day': '9:00 AM' }
      }),
      expect.any(Function)
    );

    // Should NOT call chrome.storage.local.set directly
    expect(localSetSpy).not.toHaveBeenCalled();

    // Clean up
    window.location.hash = '';
  });

  it('puts the old value back and says so when a setting fails to save', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.location.hash = '#settings';
    const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'setSettings') {
        callback?.({ error: 'quota exceeded' });
        return;
      }
      baseImpl(message, callback);
    });

    render(<Options />);
    const button = await screen.findByText('Start day: 8:00 AM');
    fireEvent.click(button);

    expect(await screen.findByText("Couldn't save setting")).toBeInTheDocument();
    expect(screen.getByTestId('test-update-setting')).toHaveTextContent('Start day: 8:00 AM');
    act(() => { toast.dismiss(); });
    window.location.hash = '';
    consoleError.mockRestore();
  });

  // Appearance comes from storage unvalidated: a value that is not an appearance gets the default look
  it.each<[unknown, string]>([
    ['vivid', 'text-white'],
    ['heatmap', 'text-white'],
    [['vivid'], 'bg-destructive'],
    [undefined, 'bg-destructive'],
  ])('styles Delete All for a stored appearance of %j', async (appearance, expected) => {
    const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'getSettings') {
        callback?.({ 'start-day': '8:00 AM', timezone: 'UTC', appearance });
        return;
      }
      baseImpl(message, callback);
    });

    render(<Options />);
    const deleteAll = (await screen.findByText('Delete All')).closest('button')!;

    await waitFor(() => expect(deleteAll).toHaveClass(expected));
    expect(deleteAll.style.backgroundColor !== '').toBe(expected === 'text-white');
  });

  it('tells the user when Delete All fails, instead of acting as if it was cancelled', async () => {
    window.location.hash = '';
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
    testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
      if (message.action === 'clearAllSnoozedTabs') {
        callback?.({ error: 'storage locked' });
        return;
      }
      baseImpl(message, callback);
    });

    render(<Options />);
    fireEvent.click(await screen.findByText('Delete All'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete All' }));

    expect(await screen.findByText("Couldn't delete snoozed tabs: storage locked")).toBeInTheDocument();
    consoleError.mockRestore();
  });

  describe('welcome after install', () => {
    const setSearch = (search: string) => {
      Object.defineProperty(window, 'location', {
        value: { search, pathname: '/src/options/index.html', hash: '' },
        writable: true,
      });
    };

    beforeEach(() => {
      testGlobals.history.replaceState = vi.fn();
    });

    afterEach(() => setSearch(''));

    it('shows the welcome with the shortcut when opened with ?welcome', async () => {
      setSearch('?welcome');
      testGlobals.chrome.commands.getAll = vi.fn((callback) =>
        callback([{ name: '_execute_action', shortcut: '⌘.' }]));

      render(<Options />);

      const welcome = await screen.findByRole('region', { name: 'Welcome to Snooooze' });
      expect(await within(welcome).findByText('⌘.')).toBeInTheDocument();
    });

    // Like a tab pick, so a later popup switch back to Snoozed is a real hash change
    it('writes #settings to the hash when Open Settings is clicked', async () => {
      setSearch('?welcome');
      render(<Options />);
      fireEvent.click(await screen.findByRole('button', { name: 'Open Settings' }));

      expect(screen.getByRole('tab', { name: /Settings/ })).toHaveAttribute('aria-selected', 'true');
      expect(testGlobals.history.replaceState).toHaveBeenCalledWith(null, '', '#settings');
    });

    it('lets Tab reach the welcome buttons first, and Got it hands focus to the selected tab', async () => {
      setSearch('?welcome');
      const user = userEvent.setup();
      render(<Options />);
      await screen.findByRole('region', { name: 'Welcome to Snooooze' });

      expect(screen.getByPlaceholderText('Search tabs...')).not.toHaveFocus();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Open Settings' })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Got it' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(screen.getByRole('tab', { name: /Snoozed/ })).toHaveFocus();
    });

    it.each([
      ['a shortcut', [{ name: '_execute_action', shortcut: '⌘.' }]],
      ['no shortcut', []],
    ])('starts on a web page with %s, since the popup cannot snooze this extension page', async (_label, cmds) => {
      setSearch('?welcome');
      testGlobals.chrome.commands.getAll = vi.fn((callback) => callback(cmds));
      render(<Options />);

      const welcome = await screen.findByRole('region', { name: 'Welcome to Snooooze' });
      if (cmds.length) await within(welcome).findByText('⌘.');
      expect(within(welcome).getByText(/^Go to a web page/)).toBeInTheDocument();
    });

    it('points to the puzzle-piece menu when Chrome reports no shortcut', async () => {
      setSearch('?welcome');
      render(<Options />);

      const welcome = await screen.findByRole('region', { name: 'Welcome to Snooooze' });
      expect(within(welcome).getByText(/open the puzzle-piece menu and click Snooooze/)).toBeInTheDocument();
      expect(welcome.querySelector('kbd')).toBeNull();
    });

    it('re-reads the shortcut when the page becomes visible again, e.g. after setting it on the shortcuts page', async () => {
      setSearch('?welcome');
      render(<Options />);
      const welcome = await screen.findByRole('region', { name: 'Welcome to Snooooze' });
      expect(welcome.querySelector('kbd')).toBeNull();

      testGlobals.chrome.commands.getAll = vi.fn((callback) =>
        callback([{ name: '_execute_action', shortcut: '⌘.' }]));
      document.dispatchEvent(new Event('visibilitychange'));

      expect(await within(welcome).findByText('⌘.')).toBeInTheDocument();
    });

    it.each([
      ['an empty shortcut', [{ name: '_execute_action', shortcut: '' }]],
      ['no action command', []],
    ])('drops a removed shortcut on the next refresh (%s)', async (_label, cmds) => {
      setSearch('?welcome');
      testGlobals.chrome.commands.getAll = vi.fn((callback) =>
        callback([{ name: '_execute_action', shortcut: '⌘.' }]));
      render(<Options />);
      const welcome = await screen.findByRole('region', { name: 'Welcome to Snooooze' });
      await within(welcome).findByText('⌘.');
      fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }));
      const settingsLabel = await screen.findByRole('status', { name: 'Global shortcut' });
      expect(settingsLabel).toHaveTextContent('⌘.');

      testGlobals.chrome.commands.getAll = vi.fn((callback) => callback(cmds));
      document.dispatchEvent(new Event('visibilitychange'));

      expect(await within(welcome).findByText(/open the puzzle-piece menu and click Snooooze/)).toBeInTheDocument();
      expect(welcome.querySelector('kbd')).toBeNull();
      expect(settingsLabel).toHaveTextContent('Not set');
    });

    it('keeps the shown shortcut when a refresh fails, and takes the next successful read', async () => {
      setSearch('?welcome');
      testGlobals.chrome.commands.getAll = vi.fn((callback) =>
        callback([{ name: '_execute_action', shortcut: '⌘.' }]));
      render(<Options />);
      const welcome = await screen.findByRole('region', { name: 'Welcome to Snooooze' });
      await within(welcome).findByText('⌘.');
      fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }));
      const settingsLabel = await screen.findByRole('status', { name: 'Global shortcut' });

      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failingGetAll = vi.fn((callback: (cmds: chrome.commands.Command[]) => void) => {
        testGlobals.chrome.runtime.lastError = { message: 'boom' };
        callback([]);
        delete testGlobals.chrome.runtime.lastError;
      });
      testGlobals.chrome.commands.getAll = failingGetAll;
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(consoleError).toHaveBeenCalledWith('Failed to load extension shortcut:', expect.any(Error)));
      consoleError.mockRestore();
      expect(failingGetAll).toHaveBeenCalledTimes(1);
      expect(within(welcome).getByText('⌘.')).toBeInTheDocument();
      expect(settingsLabel).toHaveTextContent('⌘.');

      testGlobals.chrome.commands.getAll = vi.fn((callback) =>
        callback([{ name: '_execute_action', shortcut: '⌘⇧Y' }]));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(await within(welcome).findByText('⌘⇧Y')).toBeInTheDocument();
      expect(settingsLabel).toHaveTextContent('⌘⇧Y');
    });

    it('re-reads the shortcut only while visible and stops after unmount', async () => {
      const getAll = vi.fn((callback: (cmds: chrome.commands.Command[]) => void) => callback([]));
      testGlobals.chrome.commands.getAll = getAll;
      const { unmount } = render(<Options />);
      await waitFor(() => expect(getAll).toHaveBeenCalledTimes(1));
      const visibility = vi.spyOn(document, 'visibilityState', 'get');

      try {
        visibility.mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(getAll).toHaveBeenCalledTimes(1);

        visibility.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(getAll).toHaveBeenCalledTimes(2);

        unmount();
        document.dispatchEvent(new Event('visibilitychange'));
        expect(getAll).toHaveBeenCalledTimes(2);
      } finally {
        visibility.mockRestore();
      }
    });

    it('does not show the welcome without ?welcome', async () => {
      render(<Options />);
      await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());

      expect(screen.queryByRole('region', { name: 'Welcome to Snooooze' })).not.toBeInTheDocument();
    });

    it('opens the Settings tab from the welcome', async () => {
      setSearch('?welcome');
      render(<Options />);

      fireEvent.click(await screen.findByRole('button', { name: 'Open Settings' }));

      await waitFor(() => expect(screen.getByRole('tab', { name: /Settings/ })).toHaveAttribute('aria-selected', 'true'));
    });

    it('hides the welcome on Got it and drops ?welcome so a reload does not bring it back', async () => {
      setSearch('?welcome');
      render(<Options />);

      const gotIt = await screen.findByRole('button', { name: 'Got it' });
      await waitFor(() => expect(screen.getByText('Example Tab')).toBeInTheDocument());
      testGlobals.chrome.storage.local.set.mockClear();
      testGlobals.chrome.runtime.sendMessage.mockClear();
      fireEvent.click(gotIt);

      expect(screen.queryByRole('region', { name: 'Welcome to Snooooze' })).not.toBeInTheDocument();
      // Nothing is stored: the param is the only state
      expect(testGlobals.chrome.storage.local.set).not.toHaveBeenCalled();
      expect(testGlobals.chrome.runtime.sendMessage).not.toHaveBeenCalled();
      expect(testGlobals.history.replaceState).toHaveBeenCalledWith({}, '', '/src/options/index.html');
      // Focus carries on from the selected tab instead of falling back to the page
      expect(screen.getByRole('tab', { name: /Snoozed/ })).toHaveFocus();
    });
  });

  describe('FailedTabsDialog integration', () => {
    const mockFailedTabs = [
      { id: 'tab-1', url: 'https://example.com/page1', title: 'Failed Page 1' },
      { id: 'tab-2', url: 'https://test.com/page2', title: 'Failed Page 2' },
    ];

    beforeEach(() => {
      // Setup session storage mock
      testGlobals.chrome.storage.session = {
        get: vi.fn(),
        remove: vi.fn().mockResolvedValue(undefined),
      };
      // Mock history.replaceState
      testGlobals.history.replaceState = vi.fn();
    });

    afterEach(() => {
      // Reset URL search params
      Object.defineProperty(window, 'location', {
        value: { search: '', pathname: '/src/options/index.html', hash: '' },
        writable: true,
      });
    });

    it('opens FailedTabsDialog when URL has showFailedTabs=true and session has failed tabs', async () => {
      // Set URL query param
      Object.defineProperty(window, 'location', {
        value: { search: '?showFailedTabs=true', pathname: '/src/options/index.html', hash: '' },
        writable: true,
      });

      // Mock session storage to return failed tabs
      vi.mocked(testGlobals.chrome.storage.session.get).mockResolvedValue({
        failedRestoreTabs: mockFailedTabs,
      });

      render(<Options />);

      // Wait for dialog to open
      await waitFor(() => {
        expect(screen.getByText('Failed to Restore Tabs')).toBeInTheDocument();
      });

      // Verify failed tabs are displayed
      expect(screen.getByText('Failed Page 1')).toBeInTheDocument();
      expect(screen.getByText('Failed Page 2')).toBeInTheDocument();
    });

    it('does not take "/" while the dialog is open', async () => {
      Object.defineProperty(window, 'location', {
        value: { search: '?showFailedTabs=true', pathname: '/src/options/index.html', hash: '' },
        writable: true,
      });
      vi.mocked(testGlobals.chrome.storage.session.get).mockResolvedValue({
        failedRestoreTabs: mockFailedTabs,
      });

      render(<Options />);
      await waitFor(() => expect(screen.getByText('Failed to Restore Tabs')).toBeInTheDocument());

      const notPrevented = fireEvent.keyDown(document.body, { key: '/' });

      expect(notPrevented).toBe(true);
      expect(screen.getByPlaceholderText('Search tabs...')).not.toHaveFocus();
    });

    it('does NOT open FailedTabsDialog when session storage is empty', async () => {
      // Set URL query param
      Object.defineProperty(window, 'location', {
        value: { search: '?showFailedTabs=true', pathname: '/src/options/index.html', hash: '' },
        writable: true,
      });

      // Mock session storage to return empty
      vi.mocked(testGlobals.chrome.storage.session.get).mockResolvedValue({
        failedRestoreTabs: [],
      });

      render(<Options />);

      // Wait for initial render
      await waitFor(() => {
        expect(screen.getByText(/^Snoozed ·/)).toBeInTheDocument();
      });

      // Dialog should NOT be shown
      expect(screen.queryByText('Failed to Restore Tabs')).not.toBeInTheDocument();
    });

    it('clears session storage and URL param after opening dialog', async () => {
      // Set URL query param
      Object.defineProperty(window, 'location', {
        value: { search: '?showFailedTabs=true', pathname: '/src/options/index.html', hash: '' },
        writable: true,
      });

      // Mock session storage
      vi.mocked(testGlobals.chrome.storage.session.get).mockResolvedValue({
        failedRestoreTabs: mockFailedTabs,
      });

      render(<Options />);

      await waitFor(() => {
        expect(screen.getByText('Failed to Restore Tabs')).toBeInTheDocument();
      });

      // Verify session storage was cleared
      expect(testGlobals.chrome.storage.session.remove).toHaveBeenCalledWith('failedRestoreTabs');

      // Verify URL was updated to remove query param
      expect(testGlobals.history.replaceState).toHaveBeenCalledWith(
        {},
        '',
        '/src/options/index.html'
      );
    });

    it('does NOT open dialog when URL does not have showFailedTabs param', async () => {
      // No query param
      Object.defineProperty(window, 'location', {
        value: { search: '', pathname: '/src/options/index.html', hash: '' },
        writable: true,
      });

      render(<Options />);

      await waitFor(() => {
        expect(screen.getByText(/^Snoozed ·/)).toBeInTheDocument();
      });

      // Session storage should not be checked
      expect(testGlobals.chrome.storage.session.get).not.toHaveBeenCalled();

      // Dialog should NOT be shown
      expect(screen.queryByText('Failed to Restore Tabs')).not.toBeInTheDocument();
    });
  });
  it('lists and searches tabs whose stored title is not a string, by their URL', async () => {
    window.location.hash = '';
    const base = snoozedDataV2.items['tab-1'];
    currentSnoozedData = {
      ...snoozedDataV2,
      items: {
        num: { ...base, id: 'num', url: 'https://numeric.example.com', title: 42 as unknown as string },
        obj: { ...base, id: 'obj', url: 'https://object.example.com', title: {} as unknown as string },
      },
      schedule: { [base.popTime]: ['num', 'obj'] },
    };

    render(<Options />);
    for (const url of ['https://numeric.example.com', 'https://object.example.com']) {
      expect(await screen.findByRole('button', { name: `Delete ${url}` })).toBeInTheDocument();
    }
    for (const url of ['https://numeric.example.com', 'https://object.example.com']) {
      fireEvent.change(screen.getByPlaceholderText('Search tabs...'), { target: { value: url } });
      expect(await screen.findByRole('button', { name: `Delete ${url}` })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^Delete https:/ })).toHaveLength(1);
    }
  });

  it('keeps Export and Delete All reachable when an item throws while rendering, and recovers after Delete All', async () => {
    // React logs the caught render error
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    // An untitled item whose url is an object reaches React as a child and makes it throw
    const { title: _omitted, ...untitled } = snoozedDataV2.items['tab-1'];
    currentSnoozedData = {
      ...snoozedDataV2,
      items: { 'tab-1': { ...untitled, url: {} as unknown as string } },
    };

    render(
      <OptionsErrorBoundary>
        <Options />
      </OptionsErrorBoundary>
    );

    // Items load after the first render, so wait for the fallback before clicking
    await screen.findByText('Snoozed tabs could not be displayed');
    fireEvent.click(screen.getByRole('button', { name: /Export/i }));
    expect(testGlobals.chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'exportTabs' }),
      expect.any(Function)
    );

    // Once Delete All has removed the damaged item, the page comes back
    currentSnoozedData = { version: 2, items: {}, schedule: {} };
    fireEvent.click(screen.getByRole('button', { name: /Delete All/i }));
    expect(await screen.findByText('Delete all snoozed tabs?')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete All' }));

    expect(await screen.findByText(/^Snoozed ·/)).toBeInTheDocument();
    expect(screen.queryByText('Snoozed tabs could not be displayed')).not.toBeInTheDocument();
    expect(testGlobals.chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'clearAllSnoozedTabs' }),
      expect.any(Function)
    );
    errorSpy.mockRestore();
  });

  describe('confirm dialogs', () => {
    type Reply = (response: unknown) => void;
    // Routes importTabs to the test; every other message keeps the default mock
    const mockImport = (onImport: (dryRun: boolean, reply: Reply, data: unknown) => void) => {
      const base = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
      testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string; dryRun?: boolean; data?: unknown }, callback?: Reply) => {
        if (message.action === 'importTabs') {
          onImport(!!message.dryRun, callback!, message.data);
          return;
        }
        base(message, callback);
      });
    };
    const pickFile = async (input: HTMLInputElement, name = 'import.json') => {
      await act(async () => {
        fireEvent.change(input, { target: { files: [new File(['{}'], name, { type: 'application/json' })] } });
      });
    };
    const fileInputOf = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement;
    const importDialogButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Import' });

    beforeEach(() => {
      vi.mocked(StorageService.readJsonFile).mockResolvedValue({ version: 2, items: {}, schedule: {} });
    });

    it('sends one import when Import is clicked again while the dialog is closing', async () => {
      // Keep the closing dialog mounted, as the browser does during its exit animation
      let animationName = 'none';
      const realGetComputedStyle = window.getComputedStyle;
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
        const style = realGetComputedStyle(el, pseudo);
        return new Proxy(style, {
          get: (target, key) => {
            if (key === 'animationName') return animationName;
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      });
      const real: unknown[] = [];
      mockImport((dryRun, reply, data) => {
        if (!dryRun) real.push(data);
        reply(dryRun ? { success: true, addedCount: 1, dueCount: 0 } : { success: true, addedCount: 1 });
      });

      const { container } = render(<Options />);
      await screen.findByText('Example Tab');
      await pickFile(fileInputOf(container));
      await screen.findByRole('dialog');
      const button = importDialogButton();
      animationName = 'exit';
      fireEvent.click(button);
      fireEvent.click(button);

      await screen.findByText('Imported 1 tab');
      expect(real).toHaveLength(1);
      vi.mocked(window.getComputedStyle).mockRestore();
    });

    it('imports the last file picked when an earlier preview resolves later', async () => {
      const readJson = vi.mocked(StorageService.readJsonFile);
      readJson.mockImplementation(async (file: File) => ({ file: file.name }) as never);
      const dryRuns: Record<string, Reply> = {};
      const real: unknown[] = [];
      mockImport((dryRun, reply, data) => {
        if (dryRun) dryRuns[(data as { file: string }).file] = reply;
        else {
          real.push(data);
          reply({ success: true, addedCount: 1 });
        }
      });

      const { container } = render(<Options />);
      await screen.findByText('Example Tab');
      await pickFile(fileInputOf(container), 'first.json');
      await pickFile(fileInputOf(container), 'second.json');
      // Same counts, so only the payload tells the two apart
      await act(async () => { dryRuns['second.json']({ success: true, addedCount: 1, dueCount: 0 }); });
      await act(async () => { dryRuns['first.json']({ success: true, addedCount: 1, dueCount: 0 }); });

      fireEvent.click(importDialogButton());
      await screen.findByText('Imported 1 tab');
      expect(real).toEqual([{ file: 'second.json' }]);
    });

    it('resets the file input once the file is read, so the same file can be picked again', async () => {
      mockImport((_dryRun, reply) => reply({ success: true, addedCount: 0 }));
      const { container } = render(<Options />);
      await screen.findByText('Example Tab');
      const input = fileInputOf(container);
      // fireEvent leaves value empty, so watch for the write itself
      const setValue = vi.fn();
      Object.defineProperty(input, 'value', { get: () => '', set: setValue });

      await pickFile(input);

      expect(setValue).toHaveBeenCalledWith('');
    });

    it('shows the error when the import itself fails after a good preview', async () => {
      mockImport((dryRun, reply) => reply(dryRun ? { success: true, addedCount: 1, dueCount: 0 } : { error: 'disk full' }));
      const { container } = render(<Options />);
      await screen.findByText('Example Tab');
      await pickFile(fileInputOf(container));

      fireEvent.click(importDialogButton());

      expect(await screen.findByText('Failed to import: disk full')).toBeInTheDocument();
      expect(screen.queryByText(/^Imported/)).not.toBeInTheDocument();
    });

    it('focuses the selected tab when the import dialog closes after a switch to Settings', async () => {
      let replyPreview: Reply = () => {};
      mockImport((_dryRun, reply) => { replyPreview = reply; });
      const { container } = render(<Options />);
      await screen.findByText('Example Tab');
      await pickFile(fileInputOf(container));
      // The preview is still pending while the user moves to Settings, which unmounts the Import button
      act(() => {
        // Earlier tests may have replaced window.location, so set the hash on whatever it is now
        window.location.hash = '#settings';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      await act(async () => { replyPreview({ success: true, addedCount: 1, dueCount: 0 }); });
      await screen.findByRole('dialog');

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.getByRole('tab', { name: /Settings/ })).toHaveFocus());
      window.location.hash = ''; // the hash outlives the test when window.location is a stub
    });

    it('focuses the selected tab when Delete All closes after a switch to Settings', async () => {
      render(<Options />);
      fireEvent.click(await screen.findByText('Delete All'));
      await screen.findByRole('dialog');
      // The popup can switch this page by hash while the dialog is open; button and search unmount
      act(() => {
        window.location.hash = '#settings';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.getByRole('tab', { name: /Settings/ })).toHaveFocus());
      window.location.hash = '';
    });

    it('does not take "/" while the Delete All dialog is open', async () => {
      render(<Options />);
      fireEvent.click(await screen.findByText('Delete All'));
      await screen.findByRole('dialog');

      expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(true);
      expect(screen.getByPlaceholderText('Search tabs...')).not.toHaveFocus();
    });

    it('does not take "/" while the import dialog is open', async () => {
      mockImport((_dryRun, reply) => reply({ success: true, addedCount: 1, dueCount: 0 }));
      const { container } = render(<Options />);
      await screen.findByText('Example Tab');
      await pickFile(fileInputOf(container));
      await screen.findByRole('dialog');

      expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(true);
      expect(screen.getByPlaceholderText('Search tabs...')).not.toHaveFocus();
    });

    it('shows the live count in the Delete All dialog when a tab is added while it is open', async () => {
      render(<Options />);
      fireEvent.click(await screen.findByText('Delete All'));
      expect(await screen.findByText('Delete 1 snoozed tab?')).toBeInTheDocument();

      currentSnoozedData = {
        ...snoozedDataV2,
        items: { ...snoozedDataV2.items, 'tab-2': { ...snoozedDataV2.items['tab-1'], id: 'tab-2' } },
        schedule: { '1704100000000': ['tab-1', 'tab-2'] },
      };
      await act(async () => { onChangedListener?.({ snoooze_v2: { newValue: {} } }, 'local'); });

      expect(await screen.findByText('Delete all 2 snoozed tabs?')).toBeInTheDocument();
    });

    it('focuses search on Cancel when the Delete All button left while the dialog was open', async () => {
      render(<Options />);
      fireEvent.click(await screen.findByText('Delete All'));
      await screen.findByRole('dialog');

      currentSnoozedData = { version: 2, items: {}, schedule: {} };
      await act(async () => { onChangedListener?.({ snoooze_v2: { newValue: {} } }, 'local'); });
      await screen.findByText('Snoozed · 0');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.getByPlaceholderText('Search tabs...')).toHaveFocus());
    });

    it('puts focus on search after Delete All is confirmed, and on the button after Cancel', async () => {
      render(<Options />);
      const deleteAll = (await screen.findByText('Delete All')).closest('button')!;
      fireEvent.click(deleteAll);
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(deleteAll).toHaveFocus());

      currentSnoozedData = { version: 2, items: {}, schedule: {} };
      fireEvent.click(deleteAll);
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete All' }));
      await waitFor(() => expect(screen.getByPlaceholderText('Search tabs...')).toHaveFocus());
    });
  });

  describe('error fallback', () => {
    const renderFallback = async () => {
      // React logs the caught render error
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { title: _omitted, ...untitled } = snoozedDataV2.items['tab-1'];
      currentSnoozedData = {
        ...snoozedDataV2,
        items: { 'tab-1': { ...untitled, url: {} as unknown as string } },
      };
      render(
        <OptionsErrorBoundary>
          <Options />
        </OptionsErrorBoundary>
      );
      await screen.findByText('Snoozed tabs could not be displayed');
    };

    it('returns focus to its Delete All button when the dialog is cancelled', async () => {
      await renderFallback();
      const deleteAll = screen.getByRole('button', { name: /Delete All/i });
      fireEvent.click(deleteAll);
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(deleteAll).toHaveFocus());
    });

    it('reports a failed Delete All in the fallback and stays there', async () => {
      await renderFallback();
      const baseImpl = testGlobals.chrome.runtime.sendMessage.getMockImplementation();
      testGlobals.chrome.runtime.sendMessage.mockImplementation((message: { action: string }, callback?: (response: unknown) => void) => {
        if (message.action === 'clearAllSnoozedTabs') {
          callback?.({ error: 'storage locked' });
          return;
        }
        baseImpl(message, callback);
      });

      fireEvent.click(screen.getByRole('button', { name: /Delete All/i }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete All' }));

      expect(await screen.findByText("Couldn't delete snoozed tabs: storage locked")).toBeInTheDocument();
      expect(screen.getByText('Snoozed tabs could not be displayed')).toBeInTheDocument();
    });
  });
});
