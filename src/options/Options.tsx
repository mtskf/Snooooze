import React, { useState, useEffect, useCallback, useMemo } from "react";
import logo from "../assets/logo.svg";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import {
  Trash2,
  Download,
  Upload,
  Inbox,
  Settings,
  Coffee,
  Globe,
  Search,
  X,
  AlertTriangle,
  createLucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import SnoozedList from "./SnoozedList";
import { getColorScheme } from "@/utils/snoozeOptions";
import { getHexFromClass } from "@/utils/colorUtils";
import { resolveTimezone } from "@/utils/timeUtils";
import { formatRepeat } from "@/utils/formatUtils";
import { mergeSettings } from "@/utils/settingsHelper";
import TimeSettings from "./TimeSettings";
import GlobalShortcutSettings from "./GlobalShortcutSettings";
import SnoozeActionSettings from "./SnoozeActionSettings";
import AppearanceSettings from "./AppearanceSettings";
import { StorageService } from "@/utils/StorageService";
import { sendMessage, MESSAGE_ACTIONS } from "@/messages";
import { storage, commands } from "@/utils/ChromeApi";
import FailedTabsDialog from "./FailedTabsDialog";
import ConfirmDialog from "./ConfirmDialog";
import ReviewPrompt from "./ReviewPrompt";
import WelcomeCard from "./WelcomeCard";
import { clearAllSnoozedTabs, exportSnoozedTabs } from "./dataActions";
import {
  filterByQuery,
  selectSnoozedItemsByDay,
  selectTabCount,
} from "@/utils/selectors";
import { useUndoDelete } from "./hooks/useUndoDelete";
import type { ImportTabsResponse, Repeat, SnoozedTabsResponse, Settings as SettingsType, SnoozedItemV2 } from "@/types";

interface FailedTab {
  id: string;
  url: string;
  title?: string;
  favicon?: string;
}

// lucide-react 1.x dropped brand icons; this is the GitHub mark it shipped until then, so the
// footer link looks the same.
const Github = createLucideIcon("github", [
  ["path", { d: "M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4", key: "tonef" }],
  ["path", { d: "M9 18c-4.51 2-5-2-7-2", key: "9comsn" }],
]);

const tabs = (n: number) => `${n} ${n === 1 ? "tab" : "tabs"}`;

interface PendingImport {
  // Dropped when the dialog closes: the counts alone are kept for its exit animation
  rawData: unknown;
  addedCount: number;
  dueCount: number;
}

const tabFromHash = () => (window.location.hash === "#settings" ? "settings" : "snoozed-tabs");

export default function Options() {
  const [snoozedData, setSnoozedData] = useState<SnoozedTabsResponse>({ version: 2, items: {}, schedule: {} });
  const [searchQuery, setSearchQuery] = useState("");
  const [settings, setSettings] = useState<Partial<SettingsType>>({});
  const [resetting, setResetting] = useState(false);
  // Counts settings storage events, so a failed reset can tell whether storage spoke while it was pending
  const settingsEventsRef = React.useRef(0);
  const [extensionShortcut, setExtensionShortcut] = useState<string | null>(null);
  const [sizeWarningActive, setSizeWarningActive] = useState(false);
  const [failedTabsDialogOpen, setFailedTabsDialogOpen] = useState(false);
  const [failedTabs, setFailedTabs] = useState<FailedTab[]>([]);
  // The hash names the tab: the popup opens this page, or switches an open one, by hash
  const [activeTab, setActiveTab] = useState(tabFromHash);
  // The service worker opens this page with ?welcome on a first install
  const [showWelcome, setShowWelcome] = useState(
    () => new URLSearchParams(window.location.search).has("welcome")
  );

  // The title shows the live count while the dialog is open (Delete All removes whatever is stored), then keeps
  // the last one while it closes, so it doesn't change during the exit animation after a delete
  const [deleteAllCount, setDeleteAllCount] = useState<number | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  // Set by the dry run; the dialog states what the file will do before anything is imported
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const importButtonRef = React.useRef<HTMLButtonElement>(null);
  const deleteAllButtonRef = React.useRef<HTMLButtonElement>(null);
  // Set when Delete All is confirmed: the button is about to go, so focus moves to search on close
  const deletedAllRef = React.useRef(false);
  // Each file pick takes a number; a slower earlier pick must not overwrite a later one
  const importSeqRef = React.useRef(0);
  const tabListRef = React.useRef<HTMLDivElement>(null);

  // Prompts sit just above the tabs, so when one closes, keyboard focus carries on from the selected tab
  const focusSelectedTab = () =>
    tabListRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();

  const fetchSnoozedTabs = useCallback(async () => {
    try {
      const response = await sendMessage(MESSAGE_ACTIONS.GET_SNOOZED_TABS_V2) as SnoozedTabsResponse | null;
      setSnoozedData(response || { version: 2, items: {}, schedule: {} });
    } catch (error) {
      console.error('Failed to fetch snoozed tabs:', error);
      setSnoozedData({ version: 2, items: {}, schedule: {} });
    }
  }, []);

  useEffect(() => {
    // Initial load via Background API to ensure consistent defaults
    const loadInitialData = async () => {
      try {
        const response = await sendMessage(MESSAGE_ACTIONS.GET_SETTINGS) as SettingsType | null;
        setSettings(response || {});
      } catch (error) {
        console.error('Failed to load settings:', error);
        setSettings({});
      }
    };

    loadInitialData();
    fetchSnoozedTabs();

    // An empty shortcut means the browser did not bind one, even though its shortcuts page may show the
    // manifest's suggested key greyed out (seen with an unpacked build in fresh Edge 158 profiles, ADR-033). The shortcut is
    // set on a browser page in another tab, so read it again whenever this page is shown.
    const loadShortcut = () => {
      commands.getAll().then((cmds) => {
        setExtensionShortcut(cmds.find((c) => c.name === "_execute_action")?.shortcut || null);
      }).catch((error) => {
        console.error('Failed to load extension shortcut:', error);
      });
    };
    loadShortcut();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") loadShortcut();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const onHashChange = () => setActiveTab(tabFromHash());
    window.addEventListener("hashchange", onHashChange);

    // Listen for changes
    const listener = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area === "local") {
        if (changes.snoooze_v2 || changes.snoozedTabs) {
          fetchSnoozedTabs();
        }
        // setSettings stores the merged object, so newValue is complete
        if (changes.settings) {
          settingsEventsRef.current++;
          setSettings(changes.settings.newValue || {});
        }
        if (changes.sizeWarningActive !== undefined)
          setSizeWarningActive(Boolean(changes.sizeWarningActive.newValue));
      }
    };
    chrome.storage.onChanged.addListener(listener);

    // Load size warning state
    storage.getLocal(["sizeWarningActive"]).then((res: { sizeWarningActive?: boolean }) => {
      setSizeWarningActive(Boolean(res.sizeWarningActive));
    }).catch((error) => {
      console.error('Failed to load size warning state:', error);
      // Warning state defaults to false
    });

    // Check for failed tabs dialog trigger from URL query param
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('showFailedTabs') === 'true') {
      // Load failed tabs from session storage
      storage.getSession(['failedRestoreTabs']).then((res: { failedRestoreTabs?: FailedTab[] }) => {
        const tabs = res.failedRestoreTabs;
        if (tabs && tabs.length > 0) {
          setFailedTabs(tabs);
          setFailedTabsDialogOpen(true);
          // Clear the session storage and URL param
          storage.removeSession('failedRestoreTabs');
          // Remove query param from URL without reload
          const newUrl = window.location.pathname + window.location.hash;
          window.history.replaceState({}, '', newUrl);
        }
      }).catch((error) => {
        console.error('Failed to load failed tabs:', error);
      });
    }

    return () => {
      chrome.storage.onChanged.removeListener(listener);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [fetchSnoozedTabs]);

  // Kept in the hash so the popup's switch to a tab is a real change even after the user moved
  // away from it (replaceState fires no hashchange)
  const selectTab = (tab: string) => {
    setActiveTab(tab);
    window.history.replaceState(null, "", `#${tab}`);
  };

  const updateSetting = (key: keyof SettingsType, value: unknown) => {
    const previous = settings[key];
    setSettings(prev => mergeSettings(prev, { [key]: value }));
    // Only the changed field: the service worker merges it, so a failed settings load cannot wipe the rest
    sendMessage(MESSAGE_ACTIONS.SET_SETTINGS, { data: { [key]: value } }).catch(error => {
      console.error('Failed to update settings:', error);
      // Put back only this field, so the screen matches what is stored without undoing later changes
      setSettings(prev => mergeSettings(prev, { [key]: previous }));
      toast.error("Couldn't save setting");
    });
  };

  // Reset removes the stored shortcuts (absent means defaults). Resolves to { token } on success: a new or
  // still-valid Undo token, or token null when no Undo is available (nothing was stored). Resolves to null
  // after the rollback and error toast.
  const resetShortcuts = async (): Promise<{ token: string | null } | null> => {
    // One reset in flight, across tab switches: a second would capture the optimistic state for its rollback
    setResetting(true);
    const shortcuts = settings.shortcuts;
    const eventsAtStart = settingsEventsRef.current;
    setSettings(({ shortcuts: _removed, ...rest }) => rest);
    try {
      const result = await sendMessage(MESSAGE_ACTIONS.RESET_SHORTCUTS) as unknown as { token: string | null };
      return { token: result.token };
    } catch (error) {
      console.error('Failed to reset shortcuts:', error);
      // Only if storage said nothing meanwhile: a newer value from it stays
      if (settingsEventsRef.current === eventsAtStart) setSettings(prev => ({ ...prev, shortcuts }));
      toast.error("Couldn't save setting");
      return null;
    } finally {
      setResetting(false);
    }
  };

  // Not optimistic: the screen follows storage.onChanged once it is written
  const restoreShortcuts = async (token: string) => {
    try {
      await sendMessage(MESSAGE_ACTIONS.RESTORE_SHORTCUTS, { token });
    } catch (error) {
      console.error('Failed to restore shortcuts:', error);
      toast.error("Couldn't undo the reset");
    }
  };

  const executeDeleteTab = useCallback(
    (tab: SnoozedItemV2) => sendMessage(MESSAGE_ACTIONS.REMOVE_SNOOZED_TAB, { tab }),
    []
  );

  const executeDeleteGroup = useCallback(
    (groupId: string) => sendMessage(MESSAGE_ACTIONS.REMOVE_WINDOW_GROUP, { groupId }),
    []
  );

  const undoDelete = useCallback(
    (items: SnoozedItemV2[]) => sendMessage(MESSAGE_ACTIONS.REINSERT_SNOOZED_ITEMS, { items }),
    []
  );

  // Deletes at once; the list refreshes from storage.onChanged
  const { deleteTab: clearTab, deleteGroup } = useUndoDelete({
    onDeleteTab: executeDeleteTab,
    onDeleteGroup: executeDeleteGroup,
    onUndo: undoDelete,
  });

  // The group delete removes every stored tab of the group, so Undo must carry all of
  // them, not only the ones the search filter shows
  const clearGroup = (groupId: string) => {
    deleteGroup(groupId, Object.values(snoozedData.items).filter(item => item.groupId === groupId));
  };

  // Bound to the occurrence shown: the earliest popTime of every stored member (unfiltered, so a
  // search can't change it). The service worker opens nothing if an alarm restore moved it since.
  const restoreGroup = async (groupId: string) => {
    try {
      const popTime = Math.min(
        ...Object.values(snoozedData.items).filter(item => item.groupId === groupId).map(item => item.popTime)
      );
      await sendMessage(MESSAGE_ACTIONS.RESTORE_WINDOW_GROUP, { groupId, popTime });
      // Manual refresh to ensure UI sync
      fetchSnoozedTabs();
    } catch (error) {
      console.error('Failed to restore group:', error);
      toast.error("Couldn't restore window group");
    }
  };

  const stopRepeating = async (ids: string[]) => {
    try {
      await sendMessage(MESSAGE_ACTIONS.STOP_REPEATING, { ids });
    } catch (error) {
      console.error('Failed to stop repeating:', error);
      toast.error("Couldn't stop repeating");
    }
  };

  // Import from JSON (V1/V2 format, merged with existing data via background)
  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset now so picking the same file again fires change; the File stays readable
    event.target.value = "";
    if (!file) return;
    const seq = ++importSeqRef.current;

    try {
      // Read raw JSON (no validation, background handles it)
      const rawData = await StorageService.readJsonFile(file);
      if (seq !== importSeqRef.current) return;

      // Dry run first: the dialog states what the file will do, including how many tabs open right away
      const preview = await sendMessage(MESSAGE_ACTIONS.IMPORT_TABS, { data: rawData, dryRun: true }) as ImportTabsResponse;
      if (seq !== importSeqRef.current) return;
      if (!preview.success) {
        toast.error(`Import failed: ${preview.error}`);
      } else if (!preview.addedCount) {
        toast("No tabs to import.");
      } else {
        setPendingImport({ rawData, addedCount: preview.addedCount, dueCount: preview.dueCount ?? 0 });
        setImportConfirmOpen(true);
      }
    } catch (error) {
      console.error(error);
      if (seq === importSeqRef.current) {
        toast.error(`Failed to import: ${(error as Error).message || "Invalid JSON file."}`);
      }
    }
  };

  // Takes the payload from the click's render: closing the dialog has already dropped it from state
  const confirmImport = async (rawData: unknown) => {
    try {
      // Send to background for validation, migration, and merge
      const result = await sendMessage(MESSAGE_ACTIONS.IMPORT_TABS, { data: rawData }) as ImportTabsResponse;
      if (result.success) {
        toast.success(`Imported ${tabs(result.addedCount)}`);
      } else {
        toast.error(`Import failed: ${result.error}`);
      }
    } catch (error) {
      console.error(error);
      toast.error(`Failed to import: ${(error as Error).message || "Invalid JSON file."}`);
    }
  };

  // Filter V2 data using selector
  const filteredData = useMemo(() => {
    return filterByQuery(snoozedData, searchQuery);
  }, [snoozedData, searchQuery]);

  // Days and times are shown in the timezone snooze times are computed in
  const timezone = resolveTimezone(settings.timezone);

  // Convert to display format
  const dayGroups = useMemo(() => {
    return selectSnoozedItemsByDay(filteredData, timezone);
  }, [filteredData, timezone]);

  // Restore, Delete and Stop repeating act on the whole stored group, so each group gets its
  // stored ids, repeat label and a number from the unfiltered list: a search can't change
  // them, and the number tells apart groups that look alike (two windows sent to Tomorrow
  // with the same tab). A Map, since a group ID is any string (an object would read
  // "constructor" off its prototype).
  const groups = useMemo(() => {
    const info = new Map<string, { ids: string[]; number: number; repeat: string | null }>();
    for (const day of selectSnoozedItemsByDay(snoozedData, timezone)) {
      for (const item of day.displayItems) {
        if (item.type === "group" && !info.has(item.groupId)) {
          info.set(item.groupId, { ids: [], number: info.size + 1, repeat: null });
        }
      }
    }
    for (const item of Object.values(snoozedData.items)) {
      const group = item.groupId ? info.get(item.groupId) : undefined;
      if (group) group.ids.push(item.id);
    }
    // The rule is per item: a shared rule shows as itself, differing ones (only reachable by import)
    // as "Some tabs repeat"
    const ruleKey = (r?: Repeat) => (r ? `${r.days.join()}@${r.minute}` : "");
    for (const group of info.values()) {
      const rules = group.ids.map((id) => snoozedData.items[id].repeat);
      group.repeat = rules.some((r) => ruleKey(r) !== ruleKey(rules[0]))
        ? "Some tabs repeat"
        : rules[0] ? formatRepeat(rules[0]) : null;
    }
    return info;
  }, [snoozedData, timezone]);

  const tabCount = useMemo(() => selectTabCount(snoozedData), [snoozedData]);
  // A palette with its own delete colour paints Delete All with it; otherwise the theme's destructive style
  const deleteColor = getHexFromClass(getColorScheme(settings.appearance).delete);
  const shownCount = deleteAllOpen ? tabCount : deleteAllCount;
  const matchCount = useMemo(() => selectTabCount(filteredData), [filteredData]);
  const isSearching = searchQuery.trim() !== "";

  // Dropping the param keeps a reload from showing it again
  const dismissWelcome = () => {
    focusSelectedTab();
    setShowWelcome(false);
    window.history.replaceState({}, "", window.location.pathname + window.location.hash);
  };

  const clearSearch = () => {
    setSearchQuery("");
    searchInputRef.current?.focus();
  };

  // "/" jumps to search, unless the user is typing somewhere or a dialog is open
  useEffect(() => {
    if (activeTab !== "snoozed-tabs" || failedTabsDialogOpen || deleteAllOpen || importConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "")) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeTab, failedTabsDialogOpen, deleteAllOpen, importConfirmOpen]);

  return (
    <div className="w-[672px] mx-auto py-8">
      <img src={logo} alt="Snooze" className="h-8 mb-6" />

      {snoozedData.unsaved && (
        <Alert variant="destructive" className="mb-4">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Recovered tabs aren't saved</AlertTitle>
          <AlertDescription>
            These tabs were recovered from a backup but couldn't be saved, usually because storage is
            full. Until they're saved, they can't be restored or deleted. To keep them, export them,
            then Delete All and import the file.
          </AlertDescription>
        </Alert>
      )}

      {sizeWarningActive && (
        <Alert variant="destructive" className="mb-4">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Storage is almost full</AlertTitle>
          <AlertDescription>
            Delete or restore old tabs to free up space.
          </AlertDescription>
        </Alert>
      )}

      {showWelcome && (
        <WelcomeCard
          shortcut={extensionShortcut}
          onOpenSettings={() => selectTab("settings")}
          onDismiss={dismissWelcome}
        />
      )}

      <ReviewPrompt returnFocus={focusSelectedTab} />

      <Tabs value={activeTab} onValueChange={selectTab} className="w-full">
        <TabsList ref={tabListRef} className="mb-4 bg-secondary">
          <TabsTrigger value="snoozed-tabs">
            <Inbox className="h-4 w-4 mr-2" />
            Snoozed
          </TabsTrigger>
          <TabsTrigger value="settings">
            <Settings className="h-4 w-4 mr-2" />
            Settings
          </TabsTrigger>
        </TabsList>

        <TabsContent value="snoozed-tabs">
          <Card>
            <CardHeader>
              <CardTitle>
                Snoozed · {isSearching ? `${matchCount} of ${tabCount}` : tabCount}
              </CardTitle>
              <div className="flex items-center justify-between pt-4">
                <div className="relative w-[280px]">
                  <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    ref={searchInputRef}
                    placeholder="Search tabs..."
                    aria-label="Search snoozed tabs"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      // During IME composition Esc cancels the conversion, not the query
                      if (e.key === "Escape" && searchQuery && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        setSearchQuery("");
                      }
                    }}
                    className="pl-8 pr-8 h-9 text-xs"
                    // Not while the welcome shows: Tab must reach its buttons first
                    autoFocus={!showWelcome}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="xs"
                    className="h-7 text-[10px]"
                    onClick={exportSnoozedTabs}
                  >
                    <Download className="mr-2 h-3 w-3" />
                    Export
                  </Button>
                  <Button
                    ref={importButtonRef}
                    variant="secondary"
                    size="xs"
                    className="h-7 text-[10px]"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="mr-2 h-3 w-3" />
                    Import
                  </Button>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleImport}
                    accept=".json"
                    className="hidden"
                  />

                  {tabCount > 0 && (
                    <Button
                      ref={deleteAllButtonRef}
                      className={cn(
                        "h-7 text-[10px] px-2",
                        deleteColor
                          ? "text-white hover:opacity-90"
                          : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      )}
                      style={{ backgroundColor: deleteColor }}
                      onClick={() => setDeleteAllOpen(true)}
                    >
                      <Trash2 className="mr-2 h-3 w-3" />
                      Delete All
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent>
              <SnoozedList
                dayGroups={dayGroups}
                groups={groups}
                onClearTab={clearTab}
                onStopRepeating={stopRepeating}
                onClearGroup={clearGroup}
                onRestoreGroup={restoreGroup}
                appearance={settings.appearance || "default"}
                timezone={timezone}
                empty={
                  isSearching && tabCount > 0 ? (
                    <>
                      <p>No tabs match "{searchQuery.trim()}".</p>
                      <Button variant="link" size="sm" onClick={clearSearch}>
                        Clear search
                      </Button>
                    </>
                  ) : undefined
                }
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-10">
              <TimeSettings settings={settings} updateSetting={updateSetting} />

              <div className="space-y-8 pt-6">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <label className="text-sm font-medium">
                      Keyboard Shortcuts
                    </label>
                  </div>
                </div>

                <GlobalShortcutSettings extensionShortcut={extensionShortcut} />

                <SnoozeActionSettings
                  settings={settings}
                  updateSetting={updateSetting}
                  resetting={resetting}
                  resetShortcuts={resetShortcuts}
                  restoreShortcuts={restoreShortcuts}
                  appearance={settings.appearance || "default"}
                />
              </div>

              <div className="space-y-4 pt-6">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <label className="text-sm font-medium">Appearance</label>
                  </div>
                </div>

                <AppearanceSettings
                  settings={settings}
                  updateSetting={updateSetting}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <div className="mt-8 mb-4 flex items-center justify-center gap-4 text-xs text-muted-foreground">
        <a
          href="https://mtskf.github.io/Snooooze/"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <Globe className="h-3 w-3" />
          <span>Website</span>
        </a>
        <span>•</span>
        <a
          href="https://github.com/mtskf/Snooooze"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <Github className="h-3 w-3" />
          <span>GitHub</span>
        </a>
        <span>•</span>
        <a
          href="https://x.com/snooooze_dev"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            className="h-3 w-3"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
          </svg>
          <span>X (Twitter)</span>
        </a>
        <span>•</span>
        <a
          href="https://github.com/mtskf/Snooooze/issues"
          target="_blank"
          rel="noreferrer"
          className="hover:text-foreground transition-colors"
        >
          Report an Issue
        </a>
        <span>•</span>
        <a
          href="https://buymeacoffee.com/mtskf"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <Coffee className="h-3 w-3" />
          <span>Buy me a coffee</span>
        </a>
      </div>
      <FailedTabsDialog
        open={failedTabsDialogOpen}
        onOpenChange={setFailedTabsDialogOpen}
        failedTabs={failedTabs}
      />
      <ConfirmDialog
        open={deleteAllOpen}
        onOpenChange={(open) => {
          if (!open) setDeleteAllCount(tabCount);
          setDeleteAllOpen(open);
        }}
        title={shownCount === 1 ? "Delete 1 snoozed tab?" : `Delete all ${shownCount} snoozed tabs?`}
        description="This can't be undone."
        confirmLabel="Delete All"
        destructive
        onConfirm={async () => {
          deletedAllRef.current = true;
          if (!(await clearAllSnoozedTabs())) deletedAllRef.current = false;
        }}
        returnFocus={() => {
          // The button goes with the list, after a delete or if the last tab left meanwhile: focus search then
          const button = deletedAllRef.current ? null : deleteAllButtonRef.current;
          deletedAllRef.current = false;
          // Both are gone if the page was switched to Settings while the dialog was open
          const target = button ?? searchInputRef.current;
          if (target) target.focus();
          else focusSelectedTab();
        }}
      />
      <ConfirmDialog
        open={importConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setPendingImport((pending) => pending && { ...pending, rawData: undefined });
          setImportConfirmOpen(open);
        }}
        title={`Add ${tabs(pendingImport?.addedCount ?? 0)} to your snoozed tabs?`}
        description={
          pendingImport?.dueCount
            ? `${pendingImport.dueCount} of them are already due and will open within a minute.`
            : undefined
        }
        confirmLabel="Import"
        onConfirm={() => confirmImport(pendingImport?.rawData)}
        // The Import button is gone if the preview arrived after a switch to Settings
        returnFocus={() => (importButtonRef.current ? importButtonRef.current.focus() : focusSelectedTab())}
      />
      <Toaster position="top-center" />
    </div>
  );
}
