import React, { useState, useEffect, useRef } from "react";
import logo from "../assets/logo.svg";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { getTime, minutesOfDay, nextOccurrence, resolveTimezone, settingMinutes, wallTimeToInstant } from "@/utils/timeUtils";
import { toZonedTime } from "date-fns-tz";
import {
  Clock,
  Moon,
  Sun,
  Armchair,
  Briefcase,
  CalendarDays,
  CalendarRange,
  Settings as SettingsIcon,
  Inbox,
  Archive,
  Loader2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Repeat, Settings } from "@/types";

import {
  DEFAULT_SHORTCUTS,
  DEFAULT_COLORS,
  VIVID_COLORS,
  HEATMAP_COLORS,
  DEFAULT_SETTINGS,
  OPTIONS_PAGE_PATH,
} from "@/utils/constants";

type ColorScheme = Record<string, string>;
import { useKeyboardNavigation } from "./hooks/useKeyboardNavigation";
import { sendMessage, MESSAGE_ACTIONS } from "@/messages";
import { ScopeSelector, type Scope } from "./components/ScopeSelector";
import { SnoozeItem } from "./components/SnoozeItem";
import { tabs, runtime } from "@/utils/ChromeApi";
import { getSettingsWithDefaults } from "@/utils/settingsHelper";
import { isRestorableUrl } from "@/utils/validation";

type Appearance = "default" | "vivid" | "heatmap";

// Generous enough for a cold service-worker start under memory pressure.
const SNOOZE_TIMEOUT_MS = 10_000;

// Shared by the failures a retry in this popup can fix.
const TRY_AGAIN = "Please try again.";

type RepeatChoice = "none" | "daily" | "weekdays" | "weekly";
const REPEAT_CHOICES: { value: RepeatChoice; label: string }[] = [
  { value: "none", label: "Don't repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Every weekday" },
  { value: "weekly", label: "Every week" },
];

// A calendar day's wall date ("yyyy-MM-dd"), read from the local fields it is encoded in.
const ymd = (day: Date) =>
  `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

interface SnoozeItemData {
  id: string;
  label: string;
  icon: LucideIcon;
  shortcuts: string[];
  color: string;
}

interface TabToSend {
  id: number | undefined;
  url: string | undefined;
  title: string | undefined;
  favIconUrl: string | undefined;
  index: number;
}

export default function Popup() {
  const [date, setDate] = useState<Date | undefined>();
  const [items, setItems] = useState<SnoozeItemData[]>([
    {
      id: "later-today",
      label: "Later today",
      icon: Clock,
      shortcuts: [],
      color: "text-sky-300",
    },
    {
      id: "this-evening",
      label: "This evening",
      icon: Moon,
      shortcuts: [],
      color: "text-sky-400",
    },
    {
      id: "tomorrow",
      label: "Tomorrow",
      icon: Sun,
      shortcuts: [],
      color: "text-blue-400",
    },
    {
      id: "this-weekend",
      label: "This weekend",
      icon: Armchair,
      shortcuts: [],
      color: "text-blue-500",
    },
    {
      id: "next-monday",
      label: "Next Monday",
      icon: Briefcase,
      shortcuts: [],
      color: "text-blue-600",
    },
    {
      id: "in-a-week",
      label: "In a week",
      icon: CalendarRange,
      shortcuts: [],
      color: "text-indigo-500",
    },
    {
      id: "in-a-month",
      label: "In a month",
      icon: Archive,
      shortcuts: [],
      color: "text-indigo-600",
    },
  ]);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [repeatChoice, setRepeatChoice] = useState<RepeatChoice>("none");
  const [calendarScope, setCalendarScope] = useState<Scope>("selected"); // Scope to use when snoozing via calendar
  // The scope the user chose; holding Shift borrows "window" without changing it.
  const [selectedScope, setSelectedScope] = useState<Scope>("selected");
  const [isShiftHeld, setShiftHeld] = useState(false);
  const scope: Scope = isShiftHeld ? "window" : selectedScope;
  // Shortcut state starts empty: binding defaults before stored settings arrive
  // could fire the wrong action for a user who has reassigned keys.
  const [pickDateShortcut, setPickDateShortcut] = useState("");
  const [snoozedItemsShortcut, setSnoozedItemsShortcut] = useState("");
  const [settingsShortcut, setSettingsShortcut] = useState("");
  // Roving tabindex: the options are one Tab stop, which stays on the option
  // focused last. Activation follows real DOM focus (see useKeyboardNavigation).
  const [tabStopIndex, setTabStopIndex] = useState(0);
  const optionsRef = useRef<HTMLDivElement>(null);
  const pickDateRef = useRef<HTMLButtonElement>(null);
  const [appearance, setAppearance] = useState<Appearance>("default");
  const [isSnoozing, setIsSnoozing] = useState(false);
  // The overlay only blocks clicks; keydown handlers still fire while a snooze is
  // in flight. A ref (not state) is read synchronously, so a second key press in
  // the same tick is rejected before it can send a duplicate SNOOZE.
  const snoozeInFlightRef = useRef(false);
  // Tabs whose SNOOZE timed out. The message can't be recalled, so the worker
  // may still store it; resending would store the tab twice. A worker that is
  // stuck would hang on a resend too, so skipping these loses nothing.
  const unansweredTabIdsRef = useRef(new Set<number>());
  const [snoozeError, setSnoozeError] = useState<string | null>(null);
  // Minutes since midnight, defaulting to DEFAULT_SETTINGS until settings load.
  const [startDay, setStartDay] = useState(settingMinutes(DEFAULT_SETTINGS["start-day"], "start-day"));
  const [endDay, setEndDay] = useState(settingMinutes(DEFAULT_SETTINGS["end-day"], "end-day"));
  // Labels and calendar days follow the timezone getTime() snoozes in.
  const [timezone, setTimezone] = useState(() => resolveTimezone(undefined));

  useEffect(() => {
    // Fetch settings and apply shortcuts/colors
    const loadSettings = async () => {
      try {
        // Read storage directly: a round-trip through the service worker would leave
        // shortcuts dead until the worker has woken up (slow under memory pressure).
        const settings: Settings = await getSettingsWithDefaults();

        // Merge shortcuts (spread to convert readonly arrays to mutable)
        const userShortcuts = settings.shortcuts || {};
        const mergedShortcuts = { ...DEFAULT_SHORTCUTS, ...userShortcuts };
        const finalShortcuts: Record<string, string[]> = Object.fromEntries(
          Object.entries(mergedShortcuts).map(([k, v]) => [k, [...v]])
        );

        setItems((prevItems) =>
          prevItems.map((item) => {
            let colorScheme: ColorScheme = DEFAULT_COLORS;
            const appSetting = settings.appearance;
            if (appSetting === "vivid") colorScheme = VIVID_COLORS;
            if (appSetting === "heatmap") colorScheme = HEATMAP_COLORS;
            return {
              ...item,
              shortcuts: finalShortcuts[item.id] || [],
              color: colorScheme[item.id] || item.color,
            };
          }),
        );

        // Set appearance
        setAppearance(settings.appearance || "default");

        // Set pick-date shortcut (empty string if not set)
        const pdShortcut = finalShortcuts["pick-date"]?.[0] || "";
        setPickDateShortcut(pdShortcut);

        // Set snoozed-items and settings shortcuts
        setSnoozedItemsShortcut(finalShortcuts["snoozed-items"]?.[0] || "I");
        setSettingsShortcut(finalShortcuts["settings"]?.[0] || ",");

        // start-day and end-day drive the visibility and labels below
        setStartDay(settingMinutes(settings["start-day"], "start-day"));
        setEndDay(settingMinutes(settings["end-day"], "end-day"));
        setTimezone(resolveTimezone(settings.timezone));
      } catch (error) {
        console.error('Failed to load settings:', error);
        // Use defaults on error
        setAppearance("default");
        setPickDateShortcut("");
        setSnoozedItemsShortcut("I");
        setSettingsShortcut(",");
      }
    };

    loadSettings();
  }, []);

  // Each opening of the calendar starts at "Don't repeat"
  useEffect(() => {
    if (isCalendarOpen) setRepeatChoice("none");
  }, [isCalendarOpen]);


  // Compute display items with visibility and dynamic labels.
  // Wall-clock fields of zonedNow are the current time in the user's timezone.
  const zonedNow = toZonedTime(Date.now(), timezone);
  // Compare hours and minutes: with start-day at 8:30, 8:15 is still early morning.
  const nowMinutes = minutesOfDay(zonedNow);
  const isEarlyMorning = nowMinutes < startDay;
  const isPastEndDay = nowMinutes >= endDay;
  const currentDay = zonedNow.getDay();
  const isWeekend = currentDay === 0 || currentDay === 6; // Sunday (0) or Saturday (6)

  const displayItems = items
    .filter((item) => {
      // Hide This Evening when past end-day
      if (item.id === "this-evening" && isPastEndDay) return false;
      return true;
    })
    .map((item) => {
      // Change Tomorrow to This morning when early morning
      if (item.id === "tomorrow" && isEarlyMorning) {
        return { ...item, label: "This morning" };
      }
      // Change This weekend to Next weekend when it's already weekend
      if (item.id === "this-weekend" && isWeekend) {
        return { ...item, label: "Next weekend" };
      }
      return item;
    })
    .sort((a, b) => {
      // Reorder: This morning should come before This evening
      if (a.id === "tomorrow" && isEarlyMorning && b.id === "this-evening") return -1;
      if (b.id === "tomorrow" && isEarlyMorning && a.id === "this-evening") return 1;
      return 0;
    });

  const handleSnooze = async (key: string) => {
    const time = await getTime(key);
    snoozeTabs(time);
  };

  // A picked date snoozes until start-day on that date. Calendar days are
  // local-midnight Dates standing for wall dates in the user's timezone; the
  // instant comes from that zone alone, so a DST change resolves the same on
  // any host (ADR-034).
  const startDayOn = (day: Date) =>
    wallTimeToInstant(day.getFullYear(), day.getMonth() + 1, day.getDate(), startDay, timezone);

  // One rule for both the calendar and the handler: a day whose start-day has
  // already passed would restore on the next alarm, so it can't be picked.
  // The handler re-checks the clock, so a popup left open across start-day
  // still can't snooze into the past. With a repeat it stays keyed to the
  // picked day, even when the first occurrence falls later.
  const isPastPick = (day: Date) => startDayOn(day) <= Date.now();

  // Today's wall date in the user's timezone, in the calendar's local-midnight form.
  const today = new Date(zonedNow.getFullYear(), zonedNow.getMonth(), zonedNow.getDate());

  // Open the calendar on the month holding the first pickable day. On the last
  // day of a month after start-day, the current month has none, and the
  // calendar would get no initial keyboard focus.
  const firstPickableDay = new Date(today);
  if (isPastPick(firstPickableDay)) firstPickableDay.setDate(firstPickableDay.getDate() + 1);

  const handleDateSelect = (selectedDate: Date | undefined) => {
    if (!selectedDate || isPastPick(selectedDate)) return;

    const days =
      repeatChoice === "daily" ? [0, 1, 2, 3, 4, 5, 6]
      : repeatChoice === "weekdays" ? [1, 2, 3, 4, 5]
      : [selectedDate.getDay()];
    const repeat: Repeat | undefined = repeatChoice === "none" ? undefined : { days, minute: startDay };
    // A repeat starts at its first occurrence on or after the picked day ("Every
    // weekday" with a Saturday picked starts on Monday)
    const popTime = repeat
      ? nextOccurrence(repeat, Date.now(), timezone, ymd(selectedDate))
      : startDayOn(selectedDate);

    setDate(selectedDate);
    snoozeTabsWithScope(new Date(popTime), calendarScope, repeat);
    setIsCalendarOpen(false);
  };

  // Handle snooze with explicit scope (for keyboard shortcuts with Shift)
  const handleSnoozeWithScope = async (key: string, explicitScope: Scope) => {
    const time = await getTime(key);
    snoozeTabsWithScope(time, explicitScope);
  };

  // A deliberate scope switch makes the last error stale (it was about other
  // tabs). Holding Shift only borrows the window scope, so it keeps the error.
  const selectScope = (nextScope: Scope) => {
    setSelectedScope(nextScope);
    setSnoozeError(null);
  };

  const snoozeTabs = (time: Date | null | undefined) => {
    snoozeTabsWithScope(time, scope);
  };

  const snoozeTabsWithScope = async (time: Date | null | undefined, targetScope: Scope, repeat?: Repeat) => {
    if (!time) return; // Safety check
    if (snoozeInFlightRef.current) return;
    snoozeInFlightRef.current = true;
    setSnoozeError(null);
    setIsSnoozing(true); // Show loading state

    const query =
      targetScope === "selected"
        ? { currentWindow: true, highlighted: true }
        : { currentWindow: true };

    try {
      const tabsResult = await tabs.query(query);

      // The background skips restricted pages (chrome://, etc.) without an error,
      // so filter them here: only tabs actually sent can count as snoozed.
      const restorable = tabsResult.filter((tab) => isRestorableUrl(tab.url));
      const isUnanswered = (tab: chrome.tabs.Tab) =>
        tab.id !== undefined && unansweredTabIdsRef.current.has(tab.id);
      const snoozable = restorable.filter((tab) => !isUnanswered(tab));

      // Generate groupId if multiple tabs or window scope
      // We use a simple timestamp + random suffix for unique ID
      const groupId =
        targetScope === "window"
          ? `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
          : null;

      // Use allSettled to handle partial failures gracefully
      const results = await Promise.allSettled(
        snoozable.map((tab) => performSnooze(tab, time, groupId, repeat))
      );
      const failures = results.filter((r) => r.status === "rejected");

      if (failures.length > 0) {
        console.error(`Failed to snooze ${failures.length} of ${snoozable.length} tabs:`, failures);
      }

      // Close only when something was snoozed (those tabs are already closed by the
      // background). Otherwise stay open so the user knows nothing happened.
      if (results.some((r) => r.status === "fulfilled")) {
        window.close();
        return;
      }

      // Counted after the sends, so tabs that just timed out are included.
      const unanswered = restorable.filter(isUnanswered).length;
      setSnoozeError(
        unanswered > 0
          ? `Not responding. If ${unanswered === 1 ? "this tab doesn't" : "these tabs don't"} close soon, reopen this popup and try again.`
          : snoozable.length === 0
            ? `${tabsResult.length === 1 ? "This page" : "These pages"} can't be snoozed.`
            : `Couldn't snooze ${snoozable.length === 1 ? "this tab" : "these tabs"}. ${TRY_AGAIN}`
      );
    } catch (error) {
      console.error('Unexpected error during snooze:', error);
      setSnoozeError(`Something went wrong. ${TRY_AGAIN}`);
    }
    // Reached only when nothing was snoozed (success closes the popup), so allow a retry.
    snoozeInFlightRef.current = false;
    setIsSnoozing(false);
  };

  const performSnooze = async (tab: chrome.tabs.Tab, time: Date, groupId: string | null = null, repeat?: Repeat) => {
    const tabToSend: TabToSend = {
      id: tab.id,
      url: tab.url,
      title: tab.title,
      favIconUrl: tab.favIconUrl,
      index: tab.index,
    };

    // A stuck service worker never calls back, which would leave the in-flight
    // guard set and the popup dead until reopened. Treat silence as a failure so
    // the popup takes input again, but never resend this tab (see
    // unansweredTabIdsRef).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        if (tab.id !== undefined) unansweredTabIdsRef.current.add(tab.id);
        reject(new Error("Snooze timed out"));
      }, SNOOZE_TIMEOUT_MS);
    });
    try {
      await Promise.race([
        sendMessage(MESSAGE_ACTIONS.SNOOZE, {
          tab: tabToSend,
          popTime: time.getTime(),
          groupId,
          ...(repeat && { repeat }),
        }),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  // Hidden debug command: 1-minute snooze (jjj) - DEV mode only
  const handleOneMinuteSnooze = (targetScope: Scope) => {
    const time = new Date();
    time.setMinutes(time.getMinutes() + 1);
    time.setSeconds(0, 0);
    snoozeTabsWithScope(time, targetScope);
  };

  // Use the extracted hook
  useKeyboardNavigation({
    items: displayItems,
    optionsRef,
    setShiftHeld,
    selectScope,
    scope,
    handleSnoozeWithScope,
    handleOneMinuteSnooze,
    setIsCalendarOpen,
    setCalendarScope,
    isCalendarOpen,
    pickDateShortcut,
    snoozedItemsShortcut,
    settingsShortcut,
  });

  return (
    <div className="w-[350px] bg-background text-foreground min-h-[500px] flex flex-col relative">
      {/* Loading Overlay */}
      {isSnoozing && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background/90 backdrop-blur-sm">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <span className="mt-2 text-sm text-muted-foreground">Snoozing...</span>
        </div>
      )}
      <div className="p-6 space-y-4">
        <div className="flex justify-between items-center">
          <img src={logo} alt="Snooze" className="h-6" />
          <div className="flex gap-1 items-center">
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground h-8 w-8"
              aria-label="Snoozed tabs"
              onClick={() => runtime.openOptionsPage().catch((error) => {
                console.error('Failed to open options page:', error);
              })}
            >
              <Inbox className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground h-8 w-8"
              aria-label="Settings"
              onClick={() =>
                tabs.create({
                  url: runtime.getURL(`${OPTIONS_PAGE_PATH}#settings`),
                }).catch((error) => {
                  console.error('Failed to open settings:', error);
                })
              }
            >
              <SettingsIcon className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Scope Selection */}
        <ScopeSelector scope={scope} setScope={selectScope} />

        {snoozeError && (
          <p role="alert" className="text-sm text-destructive">
            {snoozeError}
          </p>
        )}

        {/* Sub info */}

        <div ref={optionsRef} className="space-y-1">
          {displayItems.map((item, index) => (
            <SnoozeItem
              key={item.id}
              item={item}
              tabIndex={tabStopIndex === index ? 0 : -1}
              onFocus={() => setTabStopIndex(index)}
              onClick={() => handleSnooze(item.id)}
            />
          ))}

          {/* Pick Date */}
          <button
            ref={pickDateRef}
            onClick={() => {
              setCalendarScope(scope); // Capture current scope when opening via mouse
              setIsCalendarOpen(true);
            }}
            tabIndex={tabStopIndex === displayItems.length ? 0 : -1}
            onFocus={() => setTabStopIndex(displayItems.length)}
            className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-secondary/50 transition-colors group text-left focus-visible:outline-none focus-visible:bg-secondary/70 focus-visible:ring-1 focus-visible:ring-primary"
          >
            <div className="flex items-center gap-3">
              <CalendarDays
                className={cn(
                  `h-5 w-5 ${
                    appearance === "vivid"
                      ? VIVID_COLORS["pick-date"]
                      : appearance === "heatmap"
                      ? HEATMAP_COLORS["pick-date"]
                      : DEFAULT_COLORS["pick-date"]
                  }`
                )}
              />
              <span className="font-medium">Pick Date</span>
            </div>
            <div className="flex gap-1">
              <Kbd>{pickDateShortcut}</Kbd>
            </div>
          </button>
        </div>
        {/* Navigation hint */}
        <div className="text-center text-[9px] text-muted-foreground flex items-center justify-center gap-1">
          <Kbd>▲</Kbd>
          <Kbd>▼</Kbd> to navigate
        </div>
      </div>

      {/* Radix Dialog gives the calendar role="dialog", a focus trap and focus return. */}
      <Dialog open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
        <DialogContent
          hideClose
          aria-describedby={undefined}
          // Radix listens on document in the capture phase; stopping here keeps the
          // popup's window-level Escape (close the popup) from also firing.
          onEscapeKeyDown={(e) => e.stopPropagation()}
          // Radix returns focus to a DialogTrigger, and there is none (shortcuts open it
          // too), so send it back to Pick Date instead of letting it drop to <body>.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            pickDateRef.current?.focus();
          }}
          // No exit animation: while it ran, Radix kept the calendar mounted, so Enter on
          // the still-focused day could snooze after Escape, a second Escape was eaten, and
          // the fading backdrop swallowed clicks.
          overlayClassName="data-[state=closed]:!animate-none"
          className="w-auto max-w-none gap-0 p-0 bg-popover rounded-lg border-border data-[state=closed]:!animate-none"
        >
          <DialogTitle className="sr-only">Pick a date</DialogTitle>
          {/* Native select: a Radix Select would open a second layer inside the dialog and
              fight its Escape and focus handling */}
          <div className="flex items-center gap-2 px-3 pt-3">
            <label htmlFor="repeat-choice" className="text-sm text-muted-foreground">
              Repeat
            </label>
            <select
              id="repeat-choice"
              value={repeatChoice}
              onChange={(e) => setRepeatChoice(e.target.value as RepeatChoice)}
              className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {REPEAT_CHOICES.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <Calendar
            mode="single"
            selected={date}
            onSelect={handleDateSelect}
            disabled={isPastPick}
            defaultMonth={firstPickableDay}
            today={today}
            initialFocus
            weekStartsOn={1}
            captionLayout="dropdown-buttons"
            fromYear={today.getFullYear()}
            toYear={today.getFullYear() + 5}
          />
          {/* A visible way out for anyone who can't press Escape or click the backdrop */}
          <div className="flex justify-end px-3 pb-3">
            <DialogClose asChild>
              <Button variant="ghost" size="xs">Cancel</Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
