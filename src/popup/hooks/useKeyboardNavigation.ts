import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { Scope } from "../components/ScopeSelector";

export interface Binding {
  id: string;
  shortcuts: readonly string[];
  /** Match only the typed key: a digit-row key it holds still falls back to its digit for the others */
  typedKeyOnly?: boolean;
}

interface UseKeyboardNavigationProps {
  /** What each key acts on; the first binding holding the key wins. Keys match case-insensitively. */
  bindings: Binding[];
  /** A binding's key was pressed: Shift held means the window scope */
  onActivate: (id: string, scope: Scope) => void;
  /** Holds the option buttons; the arrow keys move real DOM focus between them. */
  optionsRef: RefObject<HTMLElement | null>;
  /** Holding Shift borrows the window scope; releasing it returns to the chosen scope. */
  setShiftHeld: (held: boolean) => void;
  /** Deliberate scope switch (arrow keys). */
  selectScope: (scope: Scope) => void;
  scope: Scope;
  handleOneMinuteSnooze: (scope: Scope) => void;
  isCalendarOpen: boolean;
}

// Attaches once and calls the handler from the latest committed render, so the
// handler can read any prop or state without a dependency list to keep in step.
function useWindowKeyListener(type: "keydown" | "keyup", handler: (e: KeyboardEvent) => void) {
  const handlerRef = useRef(handler);
  useLayoutEffect(() => {
    handlerRef.current = handler;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => handlerRef.current(e);
    window.addEventListener(type, listener);
    return () => window.removeEventListener(type, listener);
  }, [type]);
}

export function useKeyboardNavigation({
  bindings,
  onActivate,
  optionsRef,
  setShiftHeld,
  selectScope,
  scope,
  handleOneMinuteSnooze,
  isCalendarOpen,
}: UseKeyboardNavigationProps): void {
  // A held Enter clicks once, like a held shortcut key: its repeats activate no button anywhere,
  // including the calendar day that takes focus when Enter opens Pick Date. Capture phase, so
  // nothing below can stop it first. Ctrl/Cmd/Alt+Enter belong to the browser or OS.
  useEffect(() => {
    const stopHeldEnter = (e: KeyboardEvent) => {
      if (e.repeat && e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
    };
    window.addEventListener("keydown", stopHeldEnter, true);
    return () => window.removeEventListener("keydown", stopHeldEnter, true);
  }, []);

  // Hidden command: track consecutive "j" presses
  const jPressRef = useRef({ count: 0, lastTime: 0 });
  useWindowKeyListener("keydown", (e) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return; // Don't trigger when typing
    if (isCalendarOpen) return; // Disable shortcuts when calendar is open
    // Shortcuts are bare keys (Shift only switches scope); Ctrl/Cmd/Alt combos belong to the browser or OS
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    let key = e.key.toUpperCase();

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
    // Up/Down move real focus, so Enter/Space reach the focused button natively
    // and act on whatever has focus, however it got there (arrows, Tab, mouse).
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const options = Array.from(optionsRef.current?.querySelectorAll("button") ?? []);
      if (options.length === 0) return;
      const current = options.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.key === "ArrowDown" ? 1 : -1;
      // From outside the list, Down enters at the top and Up at the bottom.
      const next = current === -1
        ? (step === 1 ? 0 : options.length - 1)
        : (current + step + options.length) % options.length;
      options[next].focus();
      return;
    }

    // Shift handling for scope
    if (e.key === "Shift") {
      setShiftHeld(true);
      return;
    }

    // Digit-row keys fall back to their position: Shift+digit types a layout-dependent
    // symbol. The typed key wins, so a symbol shortcut saved before the editor allowed
    // only letters and digits still fires, except on a typedKeyOnly binding (Settings),
    // which matches only the typed key and never stops the fallback.
    const typed = key;
    const holds = (binding: Binding, k: string) => binding.shortcuts.some((s) => s.toUpperCase() === k);
    if (/^Digit[0-9]$/.test(e.code) && !bindings.some((b) => !b.typedKeyOnly && holds(b, key))) {
      key = e.code.slice(-1);
    }

    if (key === "ESCAPE") {
      window.close();
    }

    const binding = bindings.find((b) => holds(b, b.typedKeyOnly ? typed : key));
    // A held key acts once: after a press that only redrew a stale row, snoozing at the new
    // time takes a fresh press (SPEC: Restore time on each row)
    if (binding && !e.repeat) {
      // Use e.shiftKey directly for immediate scope detection
      onActivate(binding.id, e.shiftKey ? "window" : "selected");
    }
  });

  useWindowKeyListener("keyup", (e) => {
    if (e.key === "Shift") {
      setShiftHeld(false);
    }
  });
}
