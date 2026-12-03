import { toZonedTime, fromZonedTime } from "date-fns-tz";
import { addMonths } from "date-fns";
import { DEFAULT_SETTINGS } from "./constants";
import { getSettingsWithDefaults } from "./settingsHelper";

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

export async function getTime(timeName: TimeName | string): Promise<Date | undefined> {
  const now = Date.now();

  // One real hour, from the start of the current minute. Adding to the wall clock
  // instead would give two real hours (or none) across a DST change.
  if (timeName === "later-today") {
    return new Date(Math.floor(now / MINUTE_MS) * MINUTE_MS + HOUR_MS);
  }
  if (timeName === "pick-date") return undefined;

  const settings = await getSettingsWithDefaults();
  const timezone = resolveTimezone(settings.timezone);

  // A Date whose local fields read the wall clock in `timezone`. The day arithmetic
  // below works on those fields; fromZonedTime turns the result back into an instant.
  const zonedNow = toZonedTime(now, timezone);
  const startDay = settingMinutes(settings["start-day"], "start-day");
  let result = atMinutes(zonedNow, startDay);

  switch (timeName) {
    case "this-evening":
      // Visibility is the Popup's job: it hides this option once end-day has passed.
      result = atMinutes(zonedNow, settingMinutes(settings["end-day"], "end-day"));
      break;
    case "tomorrow":
      // Early morning exception: before today's start-day, "Tomorrow" is this morning.
      if (minutesOfDay(zonedNow) >= startDay) result.setDate(result.getDate() + 1);
      break;
    case "this-weekend":
      result.setDate(result.getDate() + daysToNextDay(result.getDay(), settings["weekend-begin"]));
      break;
    case "next-monday":
      result.setDate(result.getDate() + daysToNextDay(result.getDay(), 1));
      break;
    case "in-a-week":
      result.setDate(result.getDate() + 7);
      break;
    case "in-a-month":
      result = addMonths(result, 1);
      break;
    default:
      result = zonedNow;
  }

  return fromZonedTime(result, timezone);
}

/** Minutes since midnight shown by a Date's local fields. */
export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** A copy of `date` on the same local day, at `minutes` since midnight. */
function atMinutes(date: Date, minutes: number): Date {
  const result = new Date(date);
  result.setHours(0, minutes, 0, 0);
  return result;
}

function daysToNextDay(currentDay: number, nextDay: number): number {
  if (currentDay > 6 || currentDay < 0 || nextDay > 6 || nextDay < 0) {
    return 0;
  }

  if (nextDay <= currentDay) {
    return 7 + nextDay - currentDay;
  } else {
    return nextDay - currentDay;
  }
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
