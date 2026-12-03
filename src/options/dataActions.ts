import { StorageService } from "@/utils/StorageService";
import { sendMessage, MESSAGE_ACTIONS } from "@/messages";
import type { StorageV2 } from "@/types";

// Shared by the Options page and its error fallback, so both offer the same
// way out when stored data cannot be rendered.

// Resolves true once the tabs are cleared, false if cancelled or failed.
// Failures use alert, not a toast: the error fallback has no <Toaster>.
export async function clearAllSnoozedTabs(): Promise<boolean> {
  if (!confirm("Are you sure you want to clear all snoozed tabs?")) return false;
  try {
    await sendMessage(MESSAGE_ACTIONS.CLEAR_ALL_SNOOZED_TABS);
    return true;
  } catch (error) {
    console.error('Failed to clear all tabs:', error);
    alert(`Couldn't delete snoozed tabs: ${(error as Error).message}`);
    return false;
  }
}

// Export snoozed tabs to JSON (V2 format via background)
export async function exportSnoozedTabs() {
  try {
    const data = await sendMessage(MESSAGE_ACTIONS.EXPORT_TABS) as StorageV2 | null;
    if (!data || !data.items || Object.keys(data.items).length === 0) {
      alert("No tabs to export.");
      return;
    }
    StorageService.downloadAsJson(data);
  } catch (e) {
    alert((e as Error).message);
  }
}
