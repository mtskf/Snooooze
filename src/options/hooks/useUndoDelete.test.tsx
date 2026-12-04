import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ExternalToast } from 'sonner';
import { useUndoDelete } from './useUndoDelete';
import type { SnoozedItemV2 } from '@/types';

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
  }),
}));

import { toast } from 'sonner';

describe('useUndoDelete', () => {
  const mockTab: SnoozedItemV2 = {
    id: 'tab-1',
    url: 'https://example.com',
    title: 'Example Tab',
    creationTime: 1000,
    popTime: 3600000,
  };

  const mockGroupTabs: SnoozedItemV2[] = [
    { id: 'tab-2', url: 'https://example.com/a', title: 'Tab A', creationTime: 1000, popTime: 3600000, groupId: 'group-1' },
    { id: 'tab-3', url: 'https://example.com/b', title: 'Tab B', creationTime: 1000, popTime: 3600000, groupId: 'group-1' },
  ];

  // Options passed to each toast() call, in call order
  let toastOptions: ExternalToast[];

  const undo = (i = 0) => {
    const action = toastOptions[i]?.action;
    if (!action || typeof action !== 'object' || !('onClick' in action)) {
      throw new Error('toast has no Undo action');
    }
    (action.onClick as () => void)();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    toastOptions = [];
    vi.mocked(toast).mockImplementation((_message, options) => {
      toastOptions.push(options ?? {});
      return `toast-${toastOptions.length}`;
    });
  });

  const setup = (onUndo = vi.fn().mockResolvedValue(undefined)) => {
    const onDeleteTab = vi.fn().mockResolvedValue(undefined);
    const onDeleteGroup = vi.fn().mockResolvedValue(undefined);
    const hook = renderHook(() => useUndoDelete({ onDeleteTab, onDeleteGroup, onUndo }));
    return { onDeleteTab, onDeleteGroup, onUndo, ...hook };
  };

  it('deletes a tab at once and shows an Undo toast', () => {
    const { result, onDeleteTab } = setup();

    act(() => result.current.deleteTab(mockTab));

    expect(onDeleteTab).toHaveBeenCalledWith(mockTab);
    expect(toast).toHaveBeenCalledWith(
      '"Example Tab" deleted',
      expect.objectContaining({
        duration: 5000,
        action: expect.objectContaining({ label: 'Undo' }),
      })
    );
  });

  it('deletes a group at once and shows an Undo toast', () => {
    const { result, onDeleteGroup } = setup();

    act(() => result.current.deleteGroup('group-1', mockGroupTabs));

    expect(onDeleteGroup).toHaveBeenCalledWith('group-1');
    expect(toast).toHaveBeenCalledWith(
      'Window group (2 tabs) deleted',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) })
    );
  });

  it('truncates a long tab title in the toast', () => {
    const { result } = setup();

    act(() => result.current.deleteTab({ ...mockTab, title: 'x'.repeat(40) }));

    expect(toast).toHaveBeenCalledWith(`"${'x'.repeat(30)}..." deleted`, expect.anything());
  });

  it('deletes a tab whose stored title is not a string, and Undo puts it back', () => {
    const { result, onDeleteTab, onUndo } = setup();
    // An object with a length passes validateTabEntry, so it must not reach .slice
    const odd = { ...mockTab, title: { length: 31 } as unknown as string };

    act(() => result.current.deleteTab(odd));
    expect(onDeleteTab).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('"Tab" deleted', expect.anything());
    undo();
    expect(onUndo).toHaveBeenCalledWith([odd]);
  });

  it('puts the deleted tab back on Undo', () => {
    const { result, onUndo } = setup();

    act(() => result.current.deleteTab(mockTab));
    undo();

    expect(onUndo).toHaveBeenCalledWith([mockTab]);
  });

  it('puts every deleted group tab back on Undo', () => {
    const { result, onUndo } = setup();

    act(() => result.current.deleteGroup('group-1', mockGroupTabs));
    undo();

    expect(onUndo).toHaveBeenCalledWith(mockGroupTabs);
  });

  it('undoes each delete independently', () => {
    const { result, onUndo } = setup();

    act(() => {
      result.current.deleteTab(mockTab);
      result.current.deleteGroup('group-1', mockGroupTabs);
    });
    undo(1);

    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledWith(mockGroupTabs);
  });

  it('shows an error toast when Undo fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = setup(vi.fn().mockRejectedValue(new Error('worker unavailable')));

    act(() => result.current.deleteTab(mockTab));
    undo();

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't undo delete"));
    consoleError.mockRestore();
  });

  it('replaces the Undo toast with an error when the delete fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result, onDeleteTab, onDeleteGroup } = setup();
    onDeleteTab.mockRejectedValue(new Error('quota'));
    onDeleteGroup.mockRejectedValue(new Error('quota'));

    act(() => {
      result.current.deleteTab(mockTab);
      result.current.deleteGroup('group-1', mockGroupTabs);
    });

    await vi.waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Couldn't delete: \"Example Tab\"", { id: 'toast-1', action: undefined });
      expect(toast.error).toHaveBeenCalledWith("Couldn't delete: Window group (2 tabs)", { id: 'toast-2', action: undefined });
    });
    consoleError.mockRestore();
  });

  it('sends nothing more when the page unmounts', () => {
    const { result, onDeleteTab, onUndo, unmount } = setup();

    act(() => result.current.deleteTab(mockTab));
    unmount();

    expect(onDeleteTab).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
  });
});
