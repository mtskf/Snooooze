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

export async function getTime(timeName: TimeName | string): Promise<Date | undefined> {
  const settings = await getSettingsWithDefaults();
  const timezone = resolveTimezone(settings.timezone);

  // Current system time in UTC
  const now = new Date();

  // Convert to "Zoned Time" (a Date object where getHours() returns wall-clock time in target zone)
  // In date-fns-tz v3: toZonedTime(date, timeZone)
  const zonedNow = toZonedTime(now, timezone);
  let result: Date | undefined = new Date(zonedNow); // Copy for manipulation

  setSettingsTime(result, settings["start-day"], "start-day"); // Default "8:00 AM" or similar

  // Calculate target zoned time
  switch (timeName) {
    case "later-today":
      result = new Date(zonedNow); // Reset to "now"
      // Add hours (this is naive add, but works on "zoned" object for simple offsets)
      // Better: use result.setHours(result.getHours() + X)
      // User requested fixed 1 hour logic for "Later today"
      const hour = 1;
      result.setHours(result.getHours() + hour, 0, 0, 0);
      // Let's assume user wants exactly +3 hours from now, maybe rounded to nearest hour?
      // Looking at original code: it rounded seconds to 0.
      result.setMinutes(zonedNow.getMinutes()); // Keep minutes? Original logic setSeconds(0,0) then added hours.
      // Original: var roundedTargetNow = new Date(startTargetNow); roundedTargetNow.setSeconds(0,0);
      // result = new Date(roundedTargetNow.getTime() + ... * hour);
      // It seems it kept minutes.
      result.setSeconds(0, 0);
      break;
    case "this-evening":
      // Simply set to end-day time. Visibility is controlled by Popup (hidden when past end-day)
      setSettingsTime(result, settings["end-day"], "end-day");
      break;
    case "tomorrow":
      // Early Morning Exception: If current hour is before start-day time,
      // treat "Tomorrow" as "Today morning" (don't add a day)
      if (zonedNow.getHours() < parseTimeString(settings["start-day"])) {
        // Keeping date as "Today"
      } else {
        result.setDate(result.getDate() + 1);
      }
      break;
    case "this-weekend": {
      // daysToNextDay works on getDay() (0-6). Zoned object returns correct local day.
      const daysToWeekend = daysToNextDay(
        result.getDay(),
        settings["weekend-begin"],
      );
      result.setDate(result.getDate() + daysToWeekend);
      // Use start-day for consistency (no separate weekend start time)
      break;
    }
    case "next-monday": {
      const daysToMonday = daysToNextDay(result.getDay(), 1); // 1 is Monday
      result.setDate(result.getDate() + daysToMonday);
      break;
    }
    case "in-a-week":
      result.setDate(result.getDate() + 7);
      break;
    case "in-a-month":
      result = addMonths(result, 1);
      break;
    case "pick-date":
      result = undefined;
      break;
    default:
      // default is now (zoned)
      result = new Date(zonedNow);
  }

  if (result) {
    // Convert "Zoned Wall Time" back to "System UTC Timestamp"
    // fromZonedTime(zonedDate, timeZone) -> UTC Date
    // This handles DST transitions correctly.
    // e.g. if "Tomorrow 9AM" doesn't exist (Spring Forward skip), it adjusts?
    // Actually fromZonedTime maps strictly. If ambiguous, date-fns-tz usually picks standard or daylight based on internal logic.
    return fromZonedTime(result, timezone);
  }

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
 * Reads a start-day/end-day setting, falling back to its default when the stored value
 * is malformed. Settings come from storage, so they can be corrupt; an unparsed value
 * would make every snooze time an Invalid Date, which snooze() then rejects.
 */
function settingClock(timeStr: unknown, key: TimeSettingKey): { hour: number; minute: number } {
  return parseClock(timeStr) ?? parseClock(DEFAULT_SETTINGS[key])!;
}

/**
 * Parses a time string (e.g., "8:00 AM") and returns the hour (0-23).
 * Falls back to the hour of the default for `key` if the input is missing or malformed.
 */
export function parseTimeString(timeStr: unknown, key: TimeSettingKey = "start-day"): number {
  return settingClock(timeStr, key).hour;
}

function setSettingsTime(result: Date, timeStr: unknown, key: TimeSettingKey): Date {
  const { hour, minute } = settingClock(timeStr, key);
  result.setHours(hour, minute, 0, 0);
  return result;
}
