import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Toaster, toast } from 'sonner';
import { useUndoDelete } from './useUndoDelete';
import type { SnoozedItemV2 } from '@/types';

// Runs useUndoDelete against the real sonner Toaster (the unit tests mock it):
// the delete is sent before the toast closes, closing sends nothing more, and
// the Undo button reaches the reinsert callback. Catches a behaviour change on upgrade.

const tab: SnoozedItemV2 = {
  id: 'tab-1',
  url: 'https://example.com',
  title: 'Example Tab',
  creationTime: 0,
  popTime: 3600000,
};

interface HarnessProps {
  onDeleteTab: (tab: SnoozedItemV2) => Promise<unknown>;
  onUndo: (items: SnoozedItemV2[]) => Promise<unknown>;
}

function Harness({ onDeleteTab, onUndo }: HarnessProps) {
  const { deleteTab } = useUndoDelete({ onDeleteTab, onDeleteGroup: vi.fn().mockResolvedValue(undefined), onUndo });
  return (
    <>
      <button onClick={() => deleteTab(tab)}>delete</button>
      <Toaster />
    </>
  );
}

describe('useUndoDelete with the real sonner Toaster', () => {
  let onDeleteTab: ReturnType<typeof vi.fn<(tab: SnoozedItemV2) => Promise<unknown>>>;
  let onUndo: ReturnType<typeof vi.fn<(items: SnoozedItemV2[]) => Promise<unknown>>>;

  beforeEach(() => {
    vi.useFakeTimers();
    onDeleteTab = vi.fn().mockResolvedValue(undefined);
    onUndo = vi.fn().mockResolvedValue(undefined);
  });

  afterEach(() => {
    // sonner keeps toasts in module state and replays active ones to the next
    // Toaster that mounts (2.0.8+), so clear them to keep tests independent.
    act(() => {
      toast.dismiss();
    });
    vi.useRealTimers();
  });

  const deleteAndShowToast = () => {
    render(<Harness onDeleteTab={onDeleteTab} onUndo={onUndo} />);
    fireEvent.click(screen.getByText('delete'));
    act(() => {
      vi.advanceTimersByTime(100);
    });
  };

  it('deletes before the toast closes, and sends nothing more when it auto-closes', () => {
    deleteAndShowToast();
    expect(screen.getByText('Undo')).toBeTruthy();
    expect(onDeleteTab).toHaveBeenCalledWith(tab);

    act(() => {
      vi.advanceTimersByTime(6000);
    });

    expect(screen.queryByText('Undo')).toBeNull();
    expect(onDeleteTab).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
  });

  it('puts the tab back when Undo is clicked', () => {
    deleteAndShowToast();
    fireEvent.click(screen.getByText('Undo'));

    expect(onUndo).toHaveBeenCalledWith([tab]);
    expect(onDeleteTab).toHaveBeenCalledTimes(1);
  });

  it('replaces the Undo toast with an error that has no Undo when the delete fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    onDeleteTab.mockRejectedValue(new Error('quota'));
    deleteAndShowToast();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(screen.getByText(`Couldn't delete: "${tab.title}"`)).toBeTruthy();
    expect(screen.queryByText('Undo')).toBeNull();
    consoleError.mockRestore();
  });

  it('shows an error toast when Undo fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    onUndo.mockRejectedValue(new Error('worker unavailable'));
    deleteAndShowToast();

    fireEvent.click(screen.getByText('Undo'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(screen.getByText("Couldn't undo delete")).toBeTruthy();
    consoleError.mockRestore();
  });
});
