import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ExternalToast } from 'sonner';
import { useUndoDelete } from './useUndoDelete';
import type { SnoozedItemV2 } from '@/types';

// Mock toast from sonner
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    dismiss: vi.fn(),
  }),
}));

import { toast } from 'sonner';

// The fake toast object sonner passes to onAutoClose / onDismiss
const fakeToastT = { id: 'toast-id' } as Parameters<NonNullable<ExternalToast['onDismiss']>>[0];

describe('useUndoDelete', () => {
  const mockTab: SnoozedItemV2 = {
    id: 'tab-1',
    url: 'https://example.com',
    title: 'Example Tab',
    creationTime: Date.now(),
    popTime: Date.now() + 3600000,
  };

  const mockGroupTabs: SnoozedItemV2[] = [
    {
      id: 'tab-2',
      url: 'https://example.com/a',
      title: 'Tab A',
      creationTime: Date.now(),
      popTime: Date.now() + 3600000,
      groupId: 'group-1',
    },
    {
      id: 'tab-3',
      url: 'https://example.com/b',
      title: 'Tab B',
      creationTime: Date.now(),
      popTime: Date.now() + 3600000,
      groupId: 'group-1',
    },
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
  const autoClose = (i = 0) => toastOptions[i]?.onAutoClose?.(fakeToastT);
  const dismiss = (i = 0) => toastOptions[i]?.onDismiss?.(fakeToastT);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    toastOptions = [];
    vi.mocked(toast).mockImplementation((_message, options) => {
      toastOptions.push(options ?? {});
      return `toast-${toastOptions.length}`;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = () => {
    const onDeleteTab = vi.fn();
    const onDeleteGroup = vi.fn();
    const hook = renderHook(() => useUndoDelete({ onDeleteTab, onDeleteGroup }));
    return { onDeleteTab, onDeleteGroup, ...hook };
  };

  it('shows an Undo toast when scheduling tab delete', () => {
    const { result } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining('deleted'),
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Undo' }),
      })
    );
  });

  it('adds tab to pendingTabIds when scheduled', () => {
    const { result } = setup();

    expect(result.current.pendingTabIds.has(mockTab.id)).toBe(false);

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    expect(result.current.pendingTabIds.has(mockTab.id)).toBe(true);
  });

  // Regression: sonner pauses the toast timer on hover and while the page is
  // hidden, so a fixed wall-clock timer deleted the item while Undo was still
  // on screen. Elapsed time alone must not commit the delete.
  it('does not delete while the toast is still open, however long it stays', () => {
    const { result, onDeleteTab } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(onDeleteTab).not.toHaveBeenCalled();
    expect(result.current.pendingTabIds.has(mockTab.id)).toBe(true);
  });

  it('deletes when the toast auto-closes', () => {
    const { result, onDeleteTab } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    act(() => {
      autoClose();
    });

    expect(onDeleteTab).toHaveBeenCalledWith(mockTab);
    expect(onDeleteTab).toHaveBeenCalledTimes(1);
    expect(result.current.pendingTabIds.has(mockTab.id)).toBe(false);
  });

  it('deletes when the toast is dismissed without Undo', () => {
    const { result, onDeleteTab } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    act(() => {
      dismiss();
    });

    expect(onDeleteTab).toHaveBeenCalledWith(mockTab);
    expect(onDeleteTab).toHaveBeenCalledTimes(1);
    expect(result.current.pendingTabIds.has(mockTab.id)).toBe(false);
  });

  it('commits a delete only once even if the toast reports closing twice', () => {
    const { result, onDeleteTab } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    act(() => {
      autoClose();
      dismiss();
    });

    expect(onDeleteTab).toHaveBeenCalledTimes(1);
  });

  it('cancels delete when Undo is clicked', () => {
    const { result, onDeleteTab } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    act(() => {
      undo();
    });

    // Any later close event from the toast must not resurrect the delete
    act(() => {
      autoClose();
      dismiss();
    });

    expect(onDeleteTab).not.toHaveBeenCalled();
    expect(result.current.pendingTabIds.has(mockTab.id)).toBe(false);
  });

  it('schedules group delete for multiple tabs', () => {
    const { result } = setup();

    act(() => {
      result.current.scheduleGroupDelete('group-1', mockGroupTabs);
    });

    expect(result.current.pendingTabIds.has('tab-2')).toBe(true);
    expect(result.current.pendingTabIds.has('tab-3')).toBe(true);

    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining('2 tabs'),
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Undo' }),
      })
    );
  });

  it('deletes the group when its toast auto-closes, not before', () => {
    const { result, onDeleteGroup } = setup();

    act(() => {
      result.current.scheduleGroupDelete('group-1', mockGroupTabs);
    });

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(onDeleteGroup).not.toHaveBeenCalled();

    act(() => {
      autoClose();
    });

    expect(onDeleteGroup).toHaveBeenCalledWith('group-1');
    expect(onDeleteGroup).toHaveBeenCalledTimes(1);
    expect(result.current.pendingTabIds.has('tab-2')).toBe(false);
    expect(result.current.pendingTabIds.has('tab-3')).toBe(false);
  });

  it('deletes the group when its toast is dismissed', () => {
    const { result, onDeleteGroup } = setup();

    act(() => {
      result.current.scheduleGroupDelete('group-1', mockGroupTabs);
    });

    act(() => {
      dismiss();
    });

    expect(onDeleteGroup).toHaveBeenCalledWith('group-1');
  });

  it('cancels group delete when Undo is clicked', () => {
    const { result, onDeleteGroup } = setup();

    act(() => {
      result.current.scheduleGroupDelete('group-1', mockGroupTabs);
    });

    act(() => {
      undo();
    });

    act(() => {
      autoClose();
    });

    expect(onDeleteGroup).not.toHaveBeenCalled();
    expect(result.current.pendingTabIds.has('tab-2')).toBe(false);
    expect(result.current.pendingTabIds.has('tab-3')).toBe(false);
  });

  it('handles multiple pending deletions independently', () => {
    const { result, onDeleteTab } = setup();
    const tab2: SnoozedItemV2 = { ...mockTab, id: 'tab-other', title: 'Other Tab' };

    act(() => {
      result.current.scheduleTabDelete(mockTab);
      result.current.scheduleTabDelete(tab2);
    });

    act(() => {
      undo(0);
      autoClose(1);
    });

    expect(onDeleteTab).toHaveBeenCalledWith(tab2);
    expect(onDeleteTab).toHaveBeenCalledTimes(1);
    expect(result.current.pendingTabIds.has(mockTab.id)).toBe(false);
    expect(result.current.pendingTabIds.has(tab2.id)).toBe(false);
  });

  it('executes pending deletions on unmount', () => {
    const { result, unmount, onDeleteTab } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });

    expect(onDeleteTab).not.toHaveBeenCalled();

    unmount();

    expect(onDeleteTab).toHaveBeenCalledWith(mockTab);
    expect(onDeleteTab).toHaveBeenCalledTimes(1);

    // A close event arriving after unmount must not delete again
    autoClose();
    expect(onDeleteTab).toHaveBeenCalledTimes(1);
  });

  it('executes pending group deletions on unmount', () => {
    const { result, unmount, onDeleteGroup } = setup();

    act(() => {
      result.current.scheduleGroupDelete('group-1', mockGroupTabs);
    });

    expect(onDeleteGroup).not.toHaveBeenCalled();

    unmount();

    expect(onDeleteGroup).toHaveBeenCalledWith('group-1');
    expect(onDeleteGroup).toHaveBeenCalledTimes(1);
  });

  describe('when the page becomes hidden', () => {
    const setVisibility = (state: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
      document.dispatchEvent(new Event('visibilitychange'));
    };

    afterEach(() => {
      setVisibility('visible');
    });

    // sonner pauses its timer while hidden, so without a flush the delete
    // would wait forever and be lost if the tab is then closed.
    it('commits all pending deletions and closes their toasts', () => {
      const { result, onDeleteTab, onDeleteGroup } = setup();

      act(() => {
        result.current.scheduleTabDelete(mockTab);
        result.current.scheduleGroupDelete('group-1', mockGroupTabs);
      });

      act(() => {
        setVisibility('hidden');
      });

      expect(onDeleteTab).toHaveBeenCalledWith(mockTab);
      expect(onDeleteGroup).toHaveBeenCalledWith('group-1');
      expect(toast.dismiss).toHaveBeenCalledWith('toast-1');
      expect(toast.dismiss).toHaveBeenCalledWith('toast-2');
      expect(result.current.pendingTabIds.size).toBe(0);

      // The onDismiss that toast.dismiss() triggers must not delete again
      act(() => {
        dismiss(0);
        dismiss(1);
      });
      expect(onDeleteTab).toHaveBeenCalledTimes(1);
      expect(onDeleteGroup).toHaveBeenCalledTimes(1);
    });

    it('does not delete items that were already undone', () => {
      const { result, onDeleteTab } = setup();

      act(() => {
        result.current.scheduleTabDelete(mockTab);
      });
      act(() => {
        undo();
      });

      act(() => {
        setVisibility('hidden');
      });

      expect(onDeleteTab).not.toHaveBeenCalled();
    });

    it('ignores the page becoming visible', () => {
      const { result, onDeleteTab } = setup();

      act(() => {
        result.current.scheduleTabDelete(mockTab);
      });

      act(() => {
        setVisibility('visible');
      });

      expect(onDeleteTab).not.toHaveBeenCalled();
      expect(result.current.pendingTabIds.has(mockTab.id)).toBe(true);
    });

    it('stops listening after unmount', () => {
      const { result, unmount, onDeleteTab } = setup();

      act(() => {
        result.current.scheduleTabDelete(mockTab);
      });
      unmount();
      setVisibility('hidden');

      expect(onDeleteTab).toHaveBeenCalledTimes(1);
    });
  });

  it('does not delete on unmount after Undo', () => {
    const { result, unmount, onDeleteTab } = setup();

    act(() => {
      result.current.scheduleTabDelete(mockTab);
    });
    act(() => {
      undo();
    });

    unmount();

    expect(onDeleteTab).not.toHaveBeenCalled();
  });
});
