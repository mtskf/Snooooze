import React, { useState, useEffect, useRef } from "react";
import logo from "../assets/logo.svg";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { computeTime, instantOn, nextOccurrence, resolveTimezone, settingMinutes, wallTimeToInstant, wallToday } from "@/utils/timeUtils";
import { Settings as SettingsIcon, Inbox, Loader2 } from "lucide-react";
import type { Repeat, Settings } from "@/types";

import { DEFAULT_SHORTCUTS, OPTIONS_PAGE_PATH } from "@/utils/constants";
import { SNOOZE_OPTIONS, getColorScheme, type Appearance } from "@/utils/snoozeOptions";
import { useKeyboardNavigation, type Binding } from "./hooks/useKeyboardNavigation";
import { sendMessage, MESSAGE_ACTIONS } from "@/messages";
import { ScopeSelector, type Scope } from "./components/ScopeSelector";
import { SnoozeItem } from "./components/SnoozeItem";
import { tabs, runtime, windows } from "@/utils/ChromeApi";
import { getSettingsWithDefaults } from "@/utils/settingsHelper";
import { isRestorableUrl } from "@/utils/validation";
import { formatRestoreTime, formatTime } from "@/utils/formatUtils";

// Generous enough for a cold service-worker start under memory pressure.
const SNOOZE_TIMEOUT_MS = 10_000;

const MINUTE_MS = 60_000;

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

interface TabToSend {
  id: number | undefined;
  url: string | undefined;
  title: string | undefined;
  favIconUrl: string | undefined;
  index: number;
}

export default function Popup() {
  const [date, setDate] = useState<Date | undefined>();
  // Shortcut keys by option id; null until stored settings arrive, since binding
  // defaults first could fire the wrong action for a user who has reassigned keys.
  const [shortcuts, setShortcuts] = useState<Record<string, unknown[]> | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [repeatChoice, setRepeatChoice] = useState<RepeatChoice>("none");
  const [calendarScope, setCalendarScope] = useState<Scope>("selected"); // Scope to use when snoozing via calendar
  // The scope the user chose; holding Shift borrows "window" without changing it.
  const [selectedScope, setSelectedScope] = useState<Scope>("selected");
  const [isShiftHeld, setShiftHeld] = useState(false);
  const scope: Scope = isShiftHeld ? "window" : selectedScope;
  // Roving tabindex: the options are one Tab stop, which stays on the option
  // focused last. Activation follows real DOM focus (see useKeyboardNavigation).
  // Kept by id: the minute redraw can drop This evening or move This morning.
  const [tabStopId, setTabStopId] = useState<string>();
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
  // Stored settings (getSettingsWithDefaults never throws); null until they load, when the values
  // below take their defaults and the rows show no times.
  const [settings, setSettings] = useState<Settings | null>(null);
  // Minutes since midnight. Labels and calendar days follow the timezone computeTime() snoozes in.
  const startDay = settingMinutes(settings?.["start-day"], "start-day");
  const endDay = settingMinutes(settings?.["end-day"], "end-day");
  const timezone = resolveTimezone(settings?.timezone);
  // The clock the rows are drawn at, refreshed at each minute so a popup left open never shows a
  // stale time or label (Later today, This morning, This evening). A click reads the clock afresh.
  const [now, setNow] = useState(() => Date.now());
  // Whether an option held focus just before the last redraw (read before the DOM changes)
  const optionHadFocusRef = useRef(false);
  const redraw = (at: number) => {
    optionHadFocusRef.current = optionsRef.current?.contains(document.activeElement) ?? false;
    setNow(at);
  };
  useEffect(() => {
    const timer = setTimeout(() => redraw(Date.now()), MINUTE_MS - (now % MINUTE_MS));
    return () => clearTimeout(timer);
  }, [now]);
  // A redraw can remove the focused option (This evening at end-day), which drops focus to the
  // body; hand it to the Tab stop so Enter still acts. Focus the user had moved elsewhere,
  // or off the page, is left alone.
  useEffect(() => {
    if (!optionHadFocusRef.current) return;
    optionHadFocusRef.current = false;
    if (document.activeElement === document.body) {
      optionsRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
    }
  }, [now]);

  useEffect(() => {
    // Fetch settings and apply shortcuts/colors
    const loadSettings = async () => {
      try {
        // Read storage directly: a round-trip through the service worker would leave
        // shortcuts dead until the worker has woken up (slow under memory pressure).
        const settings: Settings = await getSettingsWithDefaults();
        // First, so a corrupt shortcuts value below cannot keep the times and snoozes from working
        setSettings(settings);

        // Storage is read unvalidated: copying each value sends a non-iterable one to the
        // catch below (a string still spreads into one key per character, as before)
        setShortcuts(Object.fromEntries(
          Object.entries({ ...DEFAULT_SHORTCUTS, ...settings.shortcuts }).map(([k, v]) => [k, [...v]])
        ));
        setAppearance(settings.appearance || "default");
      } catch (error) {
        console.error('Failed to load settings:', error);
        // No option keys on error; the Inbox and Settings keys fall back to their defaults
        setAppearance("default");
        setShortcuts({});
      }
    };

    loadSettings();
  }, []);

  // Each opening of the calendar starts at "Don't repeat"
  useEffect(() => {
    if (isCalendarOpen) setRepeatChoice("none");
  }, [isCalendarOpen]);


  // Compute display items with visibility and dynamic labels.
  // Today's wall date in the user's timezone (a UTC midnight), and the same tests computeTime
  // uses, so a label never promises a day the snooze won't use: early morning lasts while
  // today's start-day is still ahead (with start-day at 8:30, 8:15 still counts).
  const wallDate = wallToday(now, timezone);
  const isEarlyMorning = instantOn(wallDate, startDay, timezone) > now;
  const isPastEndDay = instantOn(wallDate, endDay, timezone) <= now;
  const currentDay = new Date(wallDate).getUTCDay();
  const isWeekend = currentDay === 0 || currentDay === 6; // Sunday (0) or Saturday (6)

  const colors = getColorScheme(appearance);
  // A stored key that isn't a string could never be pressed, so no row shows it. Pick Date,
  // Inbox and Settings have only ever read their first key; when it is empty or not a string,
  // Pick Date is unbound and Inbox and Settings take their default keys.
  const isString = (key: unknown): key is string => typeof key === "string";
  const firstKey = (id: string) => [shortcuts?.[id]?.[0]].filter(isString).filter((key) => key !== "");
  const keysOf = (id: string) => (id === "pick-date" ? firstKey(id) : (shortcuts?.[id] ?? []).filter(isString));
  // The time each row restores at, from the same computeTime a click snoozes with. Pick Date's
  // day is the user's, so it shows start-day alone (formatted as that minute past a UTC midnight).
  const restoreTime = (id: string) => {
    if (!settings) return undefined;
    if (id === "pick-date") return `at ${formatTime(startDay * MINUTE_MS, "UTC")}`;
    const time = computeTime(id, settings, now);
    return time === undefined ? undefined : formatRestoreTime(time, timezone, now);
  };
  const rows = SNOOZE_OPTIONS
    // This evening is gone once the working day has ended
    .filter((option) => !(option.id === "this-evening" && isPastEndDay))
    .map((option) => ({
      ...option,
      label:
        option.id === "tomorrow" && isEarlyMorning ? "This morning"
        : option.id === "this-weekend" && isWeekend ? "Next weekend"
        : option.label,
      color: colors[option.id],
      shortcuts: keysOf(option.id),
      time: restoreTime(option.id),
    }))
    // This morning comes before This evening
    .sort((a, b) => {
      if (a.id === "tomorrow" && isEarlyMorning && b.id === "this-evening") return -1;
      if (b.id === "tomorrow" && isEarlyMorning && a.id === "this-evening") return 1;
      return 0;
    });

  // The option focused last, or the first one if it has gone
  const tabStop = rows.some((row) => row.id === tabStopId) ? tabStopId : rows[0]?.id;

  // Before settings load, no key acts
  const keyOrDefault = (id: string, fallback: string) => {
    const [key = fallback] = firstKey(id);
    return shortcuts ? [key] : [];
  };
  // First match wins. Stored shortcuts can hold a key the editor would reject as taken, and
  // then Pick Date wins over the Inbox and Settings keys, which win over the snooze options.
  const bindings: Binding[] = [
    ...rows.filter((row) => row.id === "pick-date"),
    { id: "snoozed-items", shortcuts: keyOrDefault("snoozed-items", "I") },
    { id: "settings", shortcuts: keyOrDefault("settings", ","), typedKeyOnly: true },
    ...rows.filter((row) => row.id !== "pick-date"),
  ];

  // Inbox and Settings share one options tab: an open one is brought forward and switched by its
  // hash (a same-document change the page follows, keeping its query), else a new one opens.
  // Opens run one after another, so a double press finds the tab the first one created.
  const optionsQueue = useRef(Promise.resolve());
  const openOptions = (view: "snoozed-tabs" | "settings") => {
    optionsQueue.current = optionsQueue.current.then(() => openOptionsNow(view));
  };
  const openOptionsNow = async (view: "snoozed-tabs" | "settings") => {
    try {
      // getURL returns "" on failure: give up rather than open or match a URL built from it
      const page = runtime.getURL(OPTIONS_PAGE_PATH);
      if (!page) throw new Error("Options page URL unavailable");
      // The page itself, whatever its query or hash; a tab still loading names it only in pendingUrl
      const isOptionsPage = (url?: string) => url?.split(/[?#]/)[0] === page;
      const open = (await tabs.query({})).find((tab) => isOptionsPage(tab.pendingUrl || tab.url));
      const openUrl = open && (open.pendingUrl || open.url);
      if (open?.id === undefined || !openUrl) {
        // From an incognito window the page opens in a regular window, which needs bringing forward
        const created = await tabs.create({ url: `${page}#${view}` });
        await windows.update(created.windowId, { focused: true });
        return;
      }
      const url = new URL(openUrl);
      url.hash = view;
      // Both go out before either settles: once the options tab takes focus, this popup closes
      await Promise.all([
        tabs.update(open.id, { url: url.href, active: true }),
        windows.update(open.windowId, { focused: true }),
      ]);
    } catch (error) {
      console.error('Failed to open options page:', error);
    }
  };
  const openSnoozedTabs = () => openOptions("snoozed-tabs");
  const openSettings = () => openOptions("settings");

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
  const wallDay = new Date(wallDate);
  const today = new Date(wallDay.getUTCFullYear(), wallDay.getUTCMonth(), wallDay.getUTCDate());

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

  // Pick Date opens the calendar, which keeps a chosen window scope even when a
  // bare key opened it (SPEC: Scope & Shortcuts); every other option snoozes now.
  const activate = (id: string, targetScope: Scope) => {
    if (id === "snoozed-items") {
      openSnoozedTabs();
      return;
    }
    if (id === "settings") {
      openSettings();
      return;
    }
    const clickNow = Date.now();
    if (id === "pick-date") {
      // Not before settings load: the calendar would use the default start-day
      if (!settings) return;
      redraw(clickNow); // the calendar's today follows the click
      setCalendarScope(scope === "window" ? "window" : targetScope);
      setIsCalendarOpen(true);
      return;
    }
    // From the settings the rows were drawn from (keys stay unbound until they load; before
    // then only Later today, which needs none, has a time and acts).
    const time = computeTime(id, settings, clickNow);
    if (time === undefined) return;
    // The rows redraw on a timer, so a click just after a cutoff can land on a row that no longer
    // holds (This morning is now tomorrow's; This evening has passed): redraw it instead of snoozing.
    if (settings && (time <= clickNow || time !== computeTime(id, settings, now))) {
      redraw(clickNow);
      return;
    }
    snoozeTabsWithScope(new Date(time), targetScope);
  };

  // A deliberate scope switch makes the last error stale (it was about other
  // tabs). Holding Shift only borrows the window scope, so it keeps the error.
  const selectScope = (nextScope: Scope) => {
    setSelectedScope(nextScope);
    setSnoozeError(null);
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
          ? `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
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

  useKeyboardNavigation({
    bindings,
    onActivate: activate,
    optionsRef,
    setShiftHeld,
    selectScope,
    scope,
    handleOneMinuteSnooze,
    isCalendarOpen,
  });

  return (
    <div className="w-[350px] bg-background text-foreground min-h-[500px] flex flex-col relative">
      {/* Loading Overlay */}
      {isSnoozing && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background/90 backdrop-blur-xs">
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
              onClick={openSnoozedTabs}
            >
              <Inbox className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground h-8 w-8"
              aria-label="Settings"
              onClick={openSettings}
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
          {rows.map((row) => (
            <SnoozeItem
              key={row.id}
              ref={row.id === "pick-date" ? pickDateRef : undefined}
              item={row}
              tabIndex={row.id === tabStop ? 0 : -1}
              onFocus={() => setTabStopId(row.id)}
              onClick={() => activate(row.id, scope)}
            />
          ))}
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
          overlayClassName="data-[state=closed]:animate-none!"
          className="w-auto max-w-none gap-0 p-0 bg-popover rounded-lg border-border data-[state=closed]:animate-none!"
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
              className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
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
            autoFocus
            weekStartsOn={1}
            captionLayout="dropdown"
            startMonth={new Date(today.getFullYear(), 0)}
            endMonth={new Date(today.getFullYear() + 5, 11)}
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
