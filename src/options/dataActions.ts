import { toast } from "sonner";
import { StorageService } from "@/utils/StorageService";
import { sendMessage, MESSAGE_ACTIONS } from "@/messages";
import type { StorageV2 } from "@/types";

// Shared by the Options page and its error fallback, so both offer the same
// way out when stored data cannot be rendered.

// Both callers render a <Toaster>, so results are toasts. Callers confirm first.
// Resolves true once the tabs are cleared, false if it failed.
export async function clearAllSnoozedTabs(): Promise<boolean> {
  try {
    await sendMessage(MESSAGE_ACTIONS.CLEAR_ALL_SNOOZED_TABS);
    return true;
  } catch (error) {
    console.error('Failed to clear all tabs:', error);
    toast.error(`Couldn't delete snoozed tabs: ${(error as Error).message}`);
    return false;
  }
}

// Export snoozed tabs to JSON (V2 format via background)
export async function exportSnoozedTabs() {
  try {
    const data = await sendMessage(MESSAGE_ACTIONS.EXPORT_TABS) as StorageV2 | null;
    if (!data || !data.items || Object.keys(data.items).length === 0) {
      toast("No tabs to export.");
      return;
    }
    StorageService.downloadAsJson(data);
  } catch (e) {
    toast.error((e as Error).message);
  }
}
