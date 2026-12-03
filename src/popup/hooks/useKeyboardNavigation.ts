import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { runtime, tabs } from "@/utils/ChromeApi";
import { OPTIONS_PAGE_PATH } from "@/utils/constants";
import type { Scope } from "../components/ScopeSelector";

interface SnoozeItem {
  id: string;
  shortcuts: string[];
}

interface UseKeyboardNavigationProps {
  items: SnoozeItem[];
  focusedIndex: number;
  setFocusedIndex: Dispatch<SetStateAction<number>>;
  /** Momentary scope change (holding Shift). */
  setScope: Dispatch<SetStateAction<Scope>>;
  /** Deliberate scope switch (arrow keys). */
  selectScope: (scope: Scope) => void;
  scope: Scope;
  handleSnooze: (id: string) => void;
  handleSnoozeWithScope: (id: string, scope: Scope) => void;
  handleOneMinuteSnooze: (scope: Scope) => void;
  setIsCalendarOpen: Dispatch<SetStateAction<boolean>>;
  setCalendarScope: Dispatch<SetStateAction<Scope>>;
  isCalendarOpen: boolean;
  pickDateShortcut: string | null;
  snoozedItemsShortcut: string | null;
  settingsShortcut: string | null;
}

export function useKeyboardNavigation({
  items,
  focusedIndex,
  setFocusedIndex,
  setScope,
  selectScope,
  scope,
  handleSnooze,
  handleSnoozeWithScope,
  handleOneMinuteSnooze,
  setIsCalendarOpen,
  setCalendarScope,
  isCalendarOpen,
  pickDateShortcut,
  snoozedItemsShortcut,
  settingsShortcut,
}: UseKeyboardNavigationProps): void {
  // Hidden command: track consecutive "j" presses
  const jPressRef = useRef({ count: 0, lastTime: 0 });
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return; // Don't trigger when typing
      if (isCalendarOpen) return; // Disable shortcuts when calendar is open
      // Shortcuts are bare keys (Shift only switches scope); Ctrl/Cmd/Alt combos belong to the browser or OS
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      let key = e.key.toUpperCase();
      const totalOptions = items.length + 1; // items + Pick Date

      // Hidden debug command: "jjj" - 3 consecutive j presses within 500ms (DEV only)
      if (import.meta.env.DEV && e.key.toLowerCase() === "j") {
        const now = Date.now();
        if (now - jPressRef.current.lastTime < 500) {
          jPressRef.current.count++;
        } else {
          jPressRef.current.count = 1;
        }
        jPressRef.current.lastTime = now;

        if (jPressRef.current.count >= 3) {
          jPressRef.current.count = 0;
          // Shift held or window scope selected = snooze window
          const targetScope: Scope = e.shiftKey || scope === "window" ? "window" : "selected";
          handleOneMinuteSnooze(targetScope);
          return;
        }
      } else if (import.meta.env.DEV) {
        // Reset counter if any other key is pressed (DEV only)
        jPressRef.current.count = 0;
      }

      // Arrow key navigation
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        selectScope("selected");
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        selectScope("window");
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedIndex((prev) => (prev + 1) % totalOptions);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedIndex((prev) => (prev - 1 + totalOptions) % totalOptions);
        return;
      }
      if ((e.key === "Enter" || e.key === " ") && focusedIndex >= 0) {
        e.preventDefault();
        if (focusedIndex < items.length) {
          handleSnooze(items[focusedIndex].id);
        } else {
          // Opening calendar: capture current scope (Shift held or window scope selected)
          setCalendarScope(e.shiftKey || scope === "window" ? "window" : "selected");
          setIsCalendarOpen(true);
        }
        return;
      }

      // Shift handling for scope
      if (e.key === "Shift") {
        setScope("window");
        return;
      }

      // Digit-row keys fall back to their position: Shift+digit types a layout-dependent
      // symbol. The typed key wins, so a symbol shortcut saved before the editor allowed
      // only letters and digits still fires.
      const isAssigned = (k: string) =>
        items.some((i) => i.shortcuts.includes(k)) ||
        k === pickDateShortcut?.toUpperCase() ||
        k === snoozedItemsShortcut?.toUpperCase();
      if (/^Digit[0-9]$/.test(e.code) && !isAssigned(key)) {
        key = e.code.slice(-1);
      }

      if (key === "ESCAPE") {
        window.close();
      }

      // Calendar triggers (only if shortcut is set)
      if (pickDateShortcut && key === pickDateShortcut.toUpperCase()) {
        // Capture scope at the moment of opening calendar
        setCalendarScope(e.shiftKey || scope === "window" ? "window" : "selected");
        setIsCalendarOpen(true);
        return;
      }

      // Snoozed items shortcut
      if (
        snoozedItemsShortcut &&
        key === snoozedItemsShortcut.toUpperCase()
      ) {
        runtime.openOptionsPage().catch((error) => {
          console.error('Failed to open options page:', error);
        });
        return;
      }

      // Settings shortcut
      if (settingsShortcut && e.key.toUpperCase() === settingsShortcut.toUpperCase()) {
        tabs.create({
          url: runtime.getURL(`${OPTIONS_PAGE_PATH}#settings`),
        }).catch((error) => {
          console.error('Failed to open settings:', error);
        });
        return;
      }

      const item = items.find((i) => i.shortcuts.includes(key));
      if (item) {
        // Use e.shiftKey directly for immediate scope detection
        handleSnoozeWithScope(item.id, e.shiftKey ? "window" : "selected");
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      // Shift release always returns to 'selected'
      if (e.key === "Shift") {
        setScope("selected");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [
    items,
    focusedIndex,
    setFocusedIndex,
    setScope,
    selectScope,
    scope,
    handleSnooze,
    handleSnoozeWithScope,
    handleOneMinuteSnooze,
    setIsCalendarOpen,
    setCalendarScope,
    pickDateShortcut,
    snoozedItemsShortcut,
    settingsShortcut,
  ]);
}
