import { useCallback } from 'react';
import { toast } from 'sonner';
import type { SnoozedItemV2 } from '@/types';

const UNDO_TOAST_MS = 5000;
const TITLE_MAX_LENGTH = 30;

// Stored titles aren't retyped (see SnoozedList's tabName), so anything but a string is 'Tab'.
function truncateTitle(title: unknown): string {
  const text = typeof title === 'string' && title ? title : 'Tab';
  return text.length > TITLE_MAX_LENGTH ? `${text.slice(0, TITLE_MAX_LENGTH)}...` : text;
}

interface UseUndoDeleteProps {
  onDeleteTab: (tab: SnoozedItemV2) => Promise<unknown>;
  onDeleteGroup: (groupId: string) => Promise<unknown>;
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
 * source of truth and the toast is UI only. A failed delete replaces its Undo
 * toast with an error, since there is nothing to undo.
 */
export function useUndoDelete({
  onDeleteTab,
  onDeleteGroup,
  onUndo,
}: UseUndoDeleteProps): UseUndoDeleteReturn {
  const deleteWithUndo = useCallback(
    (remove: Promise<unknown>, label: string, items: SnoozedItemV2[]) => {
      const id = toast(`${label} deleted`, {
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
      remove.catch((error) => {
        console.error('Failed to delete:', error);
        // sonner merges an update into the toast by id, so the Undo action must be cleared explicitly
        toast.error(`Couldn't delete: ${label}`, { id, action: undefined });
      });
    },
    [onUndo]
  );

  const deleteTab = useCallback(
    (tab: SnoozedItemV2) => {
      deleteWithUndo(onDeleteTab(tab), `"${truncateTitle(tab.title)}"`, [tab]);
    },
    [onDeleteTab, deleteWithUndo]
  );

  const deleteGroup = useCallback(
    (groupId: string, tabs: SnoozedItemV2[]) => {
      deleteWithUndo(onDeleteGroup(groupId), `Window group (${tabs.length} tabs)`, tabs);
    },
    [onDeleteGroup, deleteWithUndo]
  );

  return { deleteTab, deleteGroup };
}
