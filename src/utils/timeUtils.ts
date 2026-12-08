import { DEFAULT_SETTINGS } from "./constants";
import { getSettingsWithDefaults } from "./settingsHelper";
import type { Repeat, Settings } from "../types";

export type TimeName =
  | "later-today"
  | "this-evening"
  | "tomorrow"
  | "this-weekend"
  | "next-monday"
  | "in-a-week"
  | "in-a-month"
  | "pick-date";

/**
 * The IANA timezone all snooze times are computed and shown in: the stored setting,
 * or the system timezone when it is missing or not a timezone Intl accepts.
 * Settings come from storage, so they can be corrupt; an invalid `timeZone` makes
 * toLocale*String throw a RangeError, which would crash the page rendering it.
 */
export function resolveTimezone(timezone: unknown): string {
  if (typeof timezone === "string" && timezone !== "") {
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: timezone });
      return timezone;
    } catch {
      // Not a timezone Intl knows: fall through to the system one.
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** The instant snooze option `timeName` restores at, from the stored settings and the clock now. */
export async function getTime(timeName: TimeName | string): Promise<Date | undefined> {
  const time = computeTime(timeName, await getSettingsWithDefaults(), Date.now());
  return time === undefined ? undefined : new Date(time);
}

/**
 * The instant (ms) snooze option `timeName` restores at, given `settings` and the clock `now`;
 * undefined for Pick Date, whose day the user picks. Pure, so the Popup can show each row's
 * time with the same answer a click snoozes with.
 */
export function computeTime(timeName: TimeName | string, settings: Settings, now: number): number | undefined {
  // One real hour, from the start of the current minute. Adding to the wall clock
  // instead would give two real hours (or none) across a DST change.
  if (timeName === "later-today") return Math.floor(now / MINUTE_MS) * MINUTE_MS + HOUR_MS;
  if (timeName === "pick-date") return undefined;

  const timezone = resolveTimezone(settings.timezone);

  const today = wallToday(now, timezone);
  const weekday = new Date(today).getUTCDay();
  const startDay = settingMinutes(settings["start-day"], "start-day");
  let minute = startDay;
  let date = today;

  switch (timeName) {
    case "this-evening":
      // Visibility is the Popup's job: it hides this option once end-day has passed.
      minute = settingMinutes(settings["end-day"], "end-day");
      break;
    case "tomorrow":
      // Early morning exception: while today's start-day is still ahead, "Tomorrow" is
      // this morning. The same test as Pick Date's, so a fold or gap cannot pick the past.
      if (instantOn(today, startDay, timezone) <= now) date += DAY_MS;
      break;
    case "this-weekend":
      date += daysUntil(weekday, weekdaySetting(settings["weekend-begin"])) * DAY_MS;
      break;
    case "next-monday":
      date += daysUntil(weekday, 1) * DAY_MS;
      break;
    case "in-a-week":
      date += 7 * DAY_MS;
      break;
    case "in-a-month": {
      // Same day next month, clamped to its last day (Jan 31 -> Feb 28/29).
      const d = new Date(today);
      const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)).getUTCDate();
      date = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, Math.min(d.getUTCDate(), lastDay));
      break;
    }
    default:
      return now;
  }

  return instantOn(date, minute, timezone);
}

/** Days from weekday `from` to the next `to` (0 = Sunday), 1-7: the same weekday is a week away. */
function daysUntil(from: number, to: number): number {
  return ((to - from + 6) % 7) + 1;
}

/** A stored weekday setting, or the default when it is not an integer 0-6 (settings can be corrupt). */
function weekdaySetting(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6
    ? value
    : DEFAULT_SETTINGS["weekend-begin"];
}

type TimeSettingKey = "start-day" | "end-day";

const TIME_PATTERN = /^(\d{1,2}):(\d{2}) (AM|PM)$/;

/** "8:00 AM" -> { hour: 8, minute: 0 }; null for anything that is not a valid 12-hour time. */
export function parseClock(timeStr: unknown): { hour: number; minute: number } | null {
  if (typeof timeStr !== "string") return null;
  const match = TIME_PATTERN.exec(timeStr.trim());
  if (!match) return null;
  const hour12 = Number(match[1]);
  const minute = Number(match[2]);
  if (hour12 < 1 || hour12 > 12 || minute > 59) return null;
  return { hour: (hour12 % 12) + (match[3] === "PM" ? 12 : 0), minute };
}

/**
 * A start-day/end-day setting as minutes since midnight ("8:30 AM" -> 510), falling
 * back to the default for `key` when the stored value is malformed. Settings come
 * from storage, so they can be corrupt; an unparsed value would make every snooze
 * time an Invalid Date, which snooze() then rejects.
 */
export function settingMinutes(timeStr: unknown, key: TimeSettingKey): number {
  const { hour, minute } = parseClock(timeStr) ?? parseClock(DEFAULT_SETTINGS[key])!;
  return hour * 60 + minute;
}

// Presets, Repeat and Pick Date read wall time through Intl with an explicit timeZone and never
// through host-zone Date fields: date-fns-tz's fromZonedTime resolves DST folds and gaps differently
// depending on the host zone (ADR-034).

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Wall-clock fields of instant `t` in `timezone`. */
function wallFields(t: number, timezone: string) {
  let format = formatters.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timezone, format);
  }
  const parts: Record<string, number> = {};
  for (const { type, value } of format.formatToParts(t)) parts[type] = Number(value);
  return parts as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
}

/** UTC offset of `timezone` at instant `t`, in ms (wall clock minus UTC). */
function offsetAt(t: number, timezone: string): number {
  const f = wallFields(t, timezone);
  const wallAsUtc = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second);
  return wallAsUtc - (t - (((t % 1000) + 1000) % 1000));
}

/**
 * The instant the wall clock in `timezone` reads `minute` past midnight on year-month-day
 * (month 1-12). A repeated hour (fold) gives the earlier reading; a skipped hour (gap) is
 * shifted forward by the gap (New York 2026-03-08 02:30 -> 03:30 EDT). Same answer on any host.
 */
export function wallTimeToInstant(year: number, month: number, day: number, minute: number, timezone: string): number {
  const u = Date.UTC(year, month - 1, day, 0, minute);
  // Offsets lie within -12h..+14h and never change twice within 72h, so these two
  // probes are the only offsets the true instant can have.
  const before = offsetAt(u - 1.5 * DAY_MS, timezone);
  const after = offsetAt(u + 1.5 * DAY_MS, timezone);
  const valid = [before, after].filter((o) => offsetAt(u - o, timezone) === o);
  return valid.length > 0 ? Math.min(...valid.map((o) => u - o)) : u - before;
}

/**
 * Today's calendar date on the wall clock in `timezone` at instant `t`, as a UTC midnight:
 * read it through UTC fields, and step it by whole days.
 */
export function wallToday(t: number, timezone: string): number {
  const f = wallFields(t, timezone);
  return Date.UTC(f.year, f.month - 1, f.day);
}

/** The instant `minute` past midnight on calendar date `date` (a UTC midnight) in `timezone`. */
export function instantOn(date: number, minute: number, timezone: string): number {
  const d = new Date(date);
  return wallTimeToInstant(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), minute, timezone);
}

/**
 * First occurrence of `repeat` strictly after `afterMs`, on a wall date in `timezone` on or
 * after `fromDate` ("yyyy-MM-dd"; default: the wall date of `afterMs`).
 */
export function nextOccurrence(repeat: Repeat, afterMs: number, timezone: string, fromDate?: string): number {
  const f = wallFields(afterMs, timezone);
  let start = Date.UTC(f.year, f.month - 1, f.day);
  if (fromDate) {
    const [y, m, d] = fromDate.split("-").map(Number);
    start = Math.max(start, Date.UTC(y, m - 1, d));
  }
  for (let k = 0; k <= 8; k++) {
    const day = new Date(start + k * DAY_MS); // a calendar date, read through UTC fields
    if (!repeat.days.includes(day.getUTCDay())) continue;
    const t = wallTimeToInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), repeat.minute, timezone);
    if (t > afterMs) return t;
  }
  throw new Error("No occurrence found"); // unreachable for a valid rule
}
