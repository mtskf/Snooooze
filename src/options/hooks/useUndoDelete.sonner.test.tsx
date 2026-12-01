import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Toaster } from 'sonner';
import { useUndoDelete } from './useUndoDelete';
import type { SnoozedItemV2 } from '@/types';

// Pins the sonner semantics useUndoDelete relies on, against the real library
// (the unit tests mock it): auto-close commits the delete, and the Undo action
// fires neither onAutoClose nor onDismiss. Catches a behaviour change on upgrade.

const tab: SnoozedItemV2 = {
  id: 'tab-1',
  url: 'https://example.com',
  title: 'Example Tab',
  creationTime: 0,
  popTime: 3600000,
};

function Harness({ onDeleteTab }: { onDeleteTab: (tab: SnoozedItemV2) => void }) {
  const { scheduleTabDelete } = useUndoDelete({ onDeleteTab, onDeleteGroup: vi.fn() });
  return (
    <>
      <button onClick={() => scheduleTabDelete(tab)}>delete</button>
      <Toaster />
    </>
  );
}

describe('useUndoDelete with the real sonner Toaster', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('commits the delete when the toast auto-closes', () => {
    const onDeleteTab = vi.fn();
    render(<Harness onDeleteTab={onDeleteTab} />);

    fireEvent.click(screen.getByText('delete'));
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByText('Undo')).toBeTruthy();
    expect(onDeleteTab).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(6000);
    });

    expect(onDeleteTab).toHaveBeenCalledTimes(1);
    expect(onDeleteTab).toHaveBeenCalledWith(tab);
  });

  it('does not delete after Undo is clicked', () => {
    const onDeleteTab = vi.fn();
    render(<Harness onDeleteTab={onDeleteTab} />);

    fireEvent.click(screen.getByText('delete'));
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(screen.getByText('Undo'));

    act(() => {
      vi.advanceTimersByTime(20000);
    });

    expect(onDeleteTab).not.toHaveBeenCalled();
  });
});
