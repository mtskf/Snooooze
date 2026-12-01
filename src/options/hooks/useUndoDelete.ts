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

  // Execute pending deletions on unmount (user left without clicking Undo).
  // Empty dependency array ensures this only runs on actual component unmount.
  useEffect(() => {
    const pendingDeletions = pendingDeletionsRef.current;
    return () => {
      pendingDeletions.forEach((pending) => pending.commit());
      pendingDeletions.clear();
    };
  }, []);

  const schedule = useCallback(
    (key: string, tabIds: string[], commit: () => void, message: string) => {
      setPendingTabIds((prev) => {
        const next = new Set(prev);
        tabIds.forEach((id) => next.add(id));
        return next;
      });
      pendingDeletionsRef.current.set(key, { tabIds, commit });

      toast(message, {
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
