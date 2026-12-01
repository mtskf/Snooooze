import { useState, useCallback, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import type { SnoozedItemV2 } from '@/types';

const UNDO_DELAY_MS = 5000;
const TITLE_MAX_LENGTH = 30;

function truncateTitle(title: string | undefined): string {
  const text = title || 'Tab';
  return text.length > TITLE_MAX_LENGTH ? `${text.slice(0, TITLE_MAX_LENGTH)}...` : text;
}

interface PendingDeletion {
  tabIds: string[];
  commit: () => void;
  toastId?: string | number;
}

interface UseUndoDeleteProps {
  onDeleteTab: (tab: SnoozedItemV2) => void;
  onDeleteGroup: (groupId: string) => void;
}

interface UseUndoDeleteReturn {
  scheduleTabDelete: (tab: SnoozedItemV2) => void;
  scheduleGroupDelete: (groupId: string, tabs: SnoozedItemV2[]) => void;
  pendingTabIds: Set<string>;
}

/**
 * Deferred delete with an Undo toast.
 *
 * The toast is the single source of truth for when a delete commits: it
 * commits on the toast's onAutoClose / onDismiss, and Undo cancels it.
 * A separate wall-clock timer would drift from the toast, because sonner
 * pauses its timer on hover and while the page is hidden, leaving an Undo
 * button on screen for an item that was already deleted.
 *
 * Since that pause also holds while hidden, pending deletes are flushed as
 * soon as the page becomes hidden (tab switch, tab close, browser quit).
 * Otherwise a delete made just before leaving would wait indefinitely, be
 * lost when the tab closes, and a due alarm could restore the still-stored
 * item.
 */
export function useUndoDelete({
  onDeleteTab,
  onDeleteGroup,
}: UseUndoDeleteProps): UseUndoDeleteReturn {
  const [pendingTabIds, setPendingTabIds] = useState<Set<string>>(new Set());
  const pendingDeletionsRef = useRef<Map<string, PendingDeletion>>(new Map());

  // Store callbacks in refs so commits always use the latest callbacks and
  // the unmount cleanup below does not re-run when they change.
  const onDeleteTabRef = useRef(onDeleteTab);
  const onDeleteGroupRef = useRef(onDeleteGroup);

  useEffect(() => {
    onDeleteTabRef.current = onDeleteTab;
    onDeleteGroupRef.current = onDeleteGroup;
  });

  const removePendingTabIds = useCallback((tabIds: string[]) => {
    setPendingTabIds((prev) => {
      const next = new Set(prev);
      tabIds.forEach((id) => next.delete(id));
      return next;
    });
  }, []);

  // Takes the deletion out of the pending map. Returns it only the first time,
  // so commit and Undo are idempotent against repeated toast events.
  const takePending = useCallback((key: string): PendingDeletion | undefined => {
    const pending = pendingDeletionsRef.current.get(key);
    pendingDeletionsRef.current.delete(key);
    return pending;
  }, []);

  const commitPending = useCallback(
    (key: string) => {
      const pending = takePending(key);
      if (!pending) return;
      pending.commit();
      removePendingTabIds(pending.tabIds);
    },
    [takePending, removePendingTabIds]
  );

  const cancelPending = useCallback(
    (key: string) => {
      const pending = takePending(key);
      if (!pending) return;
      removePendingTabIds(pending.tabIds);
    },
    [takePending, removePendingTabIds]
  );

  // Commit every pending deletion now and close its toast. Used when the user
  // leaves (page hidden or unmount): leaving without Undo confirms the delete.
  const flushPending = useCallback(() => {
    const pendingDeletions = pendingDeletionsRef.current;
    if (pendingDeletions.size === 0) return;
    const flushed = [...pendingDeletions.values()];
    // Clear first so the onDismiss fired by toast.dismiss() below is a no-op
    pendingDeletions.clear();
    flushed.forEach((pending) => {
      pending.commit();
      if (pending.toastId !== undefined) toast.dismiss(pending.toastId);
    });
    removePendingTabIds(flushed.flatMap((pending) => pending.tabIds));
  }, [removePendingTabIds]);

  // flushPending is stable, so this subscribes once and flushes on real unmount
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPending();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushPending();
    };
  }, [flushPending]);

  const schedule = useCallback(
    (key: string, tabIds: string[], commit: () => void, message: string) => {
      setPendingTabIds((prev) => {
        const next = new Set(prev);
        tabIds.forEach((id) => next.add(id));
        return next;
      });
      const pending: PendingDeletion = { tabIds, commit };
      pendingDeletionsRef.current.set(key, pending);

      pending.toastId = toast(message, {
        duration: UNDO_DELAY_MS,
        action: {
          label: 'Undo',
          onClick: () => cancelPending(key),
        },
        // sonner fires onAutoClose when its (pausable) timer ends, and
        // onDismiss for close button, swipe, or toast.dismiss(). The Undo
        // action fires neither.
        onAutoClose: () => commitPending(key),
        onDismiss: () => commitPending(key),
      });
    },
    [cancelPending, commitPending]
  );

  const scheduleTabDelete = useCallback(
    (tab: SnoozedItemV2) => {
      schedule(
        `tab-${tab.id}`,
        [tab.id],
        () => onDeleteTabRef.current(tab),
        `"${truncateTitle(tab.title)}" deleted`
      );
    },
    [schedule]
  );

  const scheduleGroupDelete = useCallback(
    (groupId: string, tabs: SnoozedItemV2[]) => {
      schedule(
        `group-${groupId}`,
        tabs.map((t) => t.id),
        () => onDeleteGroupRef.current(groupId),
        `Window group (${tabs.length} tabs) deleted`
      );
    },
    [schedule]
  );

  return {
    scheduleTabDelete,
    scheduleGroupDelete,
    pendingTabIds,
  };
}
