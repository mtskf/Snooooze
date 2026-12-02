import { useCallback } from 'react';
import { toast } from 'sonner';
import type { SnoozedItemV2 } from '@/types';

const UNDO_TOAST_MS = 5000;
const TITLE_MAX_LENGTH = 30;

function truncateTitle(title: string | undefined): string {
  const text = title || 'Tab';
  return text.length > TITLE_MAX_LENGTH ? `${text.slice(0, TITLE_MAX_LENGTH)}...` : text;
}

interface UseUndoDeleteProps {
  onDeleteTab: (tab: SnoozedItemV2) => void;
  onDeleteGroup: (groupId: string) => void;
  onUndo: (items: SnoozedItemV2[]) => Promise<unknown>;
}

interface UseUndoDeleteReturn {
  deleteTab: (tab: SnoozedItemV2) => void;
  deleteGroup: (groupId: string, tabs: SnoozedItemV2[]) => void;
}

/**
 * Delete at once, with an Undo toast that puts the deleted items back.
 *
 * The delete is never deferred to the toast closing: a message sent while the
 * page is being torn down is dropped when the service worker is asleep, so
 * nothing may depend on the page staying alive. Storage stays the single
 * source of truth and the toast is UI only.
 */
export function useUndoDelete({
  onDeleteTab,
  onDeleteGroup,
  onUndo,
}: UseUndoDeleteProps): UseUndoDeleteReturn {
  const showUndoToast = useCallback(
    (message: string, items: SnoozedItemV2[]) => {
      toast(message, {
        duration: UNDO_TOAST_MS,
        action: {
          label: 'Undo',
          onClick: () => {
            onUndo(items).catch((error) => {
              console.error('Failed to undo delete:', error);
              toast.error("Couldn't undo delete");
            });
          },
        },
      });
    },
    [onUndo]
  );

  const deleteTab = useCallback(
    (tab: SnoozedItemV2) => {
      onDeleteTab(tab);
      showUndoToast(`"${truncateTitle(tab.title)}" deleted`, [tab]);
    },
    [onDeleteTab, showUndoToast]
  );

  const deleteGroup = useCallback(
    (groupId: string, tabs: SnoozedItemV2[]) => {
      onDeleteGroup(groupId);
      showUndoToast(`Window group (${tabs.length} tabs) deleted`, tabs);
    },
    [onDeleteGroup, showUndoToast]
  );

  return { deleteTab, deleteGroup };
}
