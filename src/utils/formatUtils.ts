/**
 * Format utilities for date, time, and URL display
 */

import { addDays } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import type { Repeat } from "../types";
import { wallToday } from "./timeUtils";

/** Same calendar date, read from wall-clock fields (as produced by toZonedTime). */
function isSameWallDate(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Format a date as relative day label or localized full date.
 *
 * Returns "Today" or "Tomorrow" for the current day or next day in `timezone`,
 * otherwise returns full date in format like "Monday, January 15".
 *
 * Timezone behavior:
 * - Both `date` and "now" are read as calendar dates in `timezone`, the one snooze
 *   times are computed in, so labels match the snooze even when it differs from the
 *   system timezone
 * - Date-only comparison (ignores time component)
 *
 * @param date - Date to format
 * @param timezone - IANA timezone to read dates in (see resolveTimezone)
 * @returns Relative day string ("Today"/"Tomorrow") or formatted date
 *
 * @example
 * ```ts
 * formatDay(new Date(), "Asia/Tokyo") // "Today"
 * formatDay(new Date(Date.now() + 86400000), "Asia/Tokyo") // "Tomorrow"
 * formatDay(new Date('2025-01-15T12:00:00Z'), "Asia/Tokyo") // "Wednesday, January 15"
 * ```
 */
export function formatDay(date: Date, timezone: string): string {
  const today = toZonedTime(Date.now(), timezone);
  const target = toZonedTime(date, timezone);

  if (isSameWallDate(target, today)) {
    return "Today";
  }
  if (isSameWallDate(target, addDays(today, 1))) {
    return "Tomorrow";
  }

  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: timezone,
  });
}

/**
 * Format a timestamp as localized time string in 12-hour format, in `timezone`.
 *
 * Outputs time with minutes and AM/PM indicator using user's locale.
 * Hour component is displayed without leading zero (e.g., "2:30 PM" not "02:30 PM").
 *
 * @param timestamp - Unix timestamp in milliseconds
 * @param timezone - IANA timezone to show the time in (see resolveTimezone)
 * @returns Localized time string (e.g., "2:30 PM", "11:45 AM")
 *
 * @example
 * ```ts
 * formatTime(1705334400000, "UTC") // "4:00 PM" (locale-dependent)
 * formatTime(Date.now(), "Asia/Tokyo") // Current Tokyo time like "3:45 PM"
 * ```
 */
export function formatTime(timestamp: number, timezone: string): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: timezone,
  });
}

/**
 * A snooze option's restore time for its Popup row, read in `timezone`: the time alone
 * today ("4:00 PM"), with the weekday within the next six days ("Tue 8:00 AM"), and with
 * the date from a week on ("Jan 12, 8:00 AM"), where the same weekday would be ambiguous.
 * In the user's locale unless `locale` is given.
 */
export function formatRestoreTime(t: number, timezone: string, now: number, locale?: Intl.LocalesArgument): string {
  const days = Math.round((wallToday(t, timezone) - wallToday(now, timezone)) / 86_400_000);
  const day: Intl.DateTimeFormatOptions =
    days === 0 ? {} : days < 7 ? { weekday: "short" } : { month: "short", day: "numeric" };
  return new Date(t).toLocaleString(locale, {
    ...day,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: timezone,
  });
}

/**
 * Extract hostname from a URL string with safe error handling.
 *
 * Parses the URL and returns only the hostname portion.
 * Returns "Unknown" for invalid URLs or missing input.
 *
 * Error handling:
 * - undefined/null/empty string → "Unknown"
 * - URL exceeding 2048 characters (RFC 2616 limit) → "Unknown"
 * - Malformed URL (invalid protocol, etc.) → "Unknown"
 * - Valid URL → hostname only (without protocol/path)
 *
 * @param url - URL string to parse (can be undefined)
 * @returns Hostname extracted from URL, or "Unknown" on error
 *
 * @security URL length is limited to 2048 characters to prevent ReDoS attacks
 *
 * @example
 * ```ts
 * getHostname("https://example.com/path") // "example.com"
 * getHostname("chrome://extensions") // "extensions"
 * getHostname("invalid-url") // "Unknown"
 * getHostname(undefined) // "Unknown"
 * getHostname("http://example.com/" + "a".repeat(3000)) // "Unknown"
 * ```
 */
export function getHostname(url: string | undefined): string {
  // Prevent ReDoS attacks by limiting URL length (RFC 2616 recommended limit)
  if (!url || url.length > 2048) return "Unknown";
  try {
    return new URL(url).hostname;
  } catch {
    return "Unknown";
  }
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * A repeat rule in words: "Every day", "Every weekday", "Every Monday", or short
 * weekday names for any other set ("Every Mon, Wed"). The time is shown separately.
 */
export function formatRepeat({ days }: Repeat): string {
  if (days.length === 7) return "Every day";
  if (days.join() === "1,2,3,4,5") return "Every weekday";
  if (days.length === 1) return `Every ${WEEKDAY_NAMES[days[0]]}`;
  return `Every ${days.map((d) => WEEKDAY_NAMES[d].slice(0, 3)).join(", ")}`;
}
