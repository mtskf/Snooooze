import { getTimezoneOffset } from "date-fns-tz";

const HOUR = 3_600_000;
// Offsets these zones have in January 2024, the month tests using this module run in.
const REFERENCE = Date.UTC(2024, 0, 15);
const CANDIDATES = ["America/Los_Angeles", "Europe/London", "Asia/Tokyo"];

/** Wall-clock lead of `timezone` over the system timezone, in hours, 0 <= lead < 24. */
function leadOverSystem(timezone: string): number {
  const systemOffset = -new Date(REFERENCE).getTimezoneOffset() * 60_000;
  const lead = (getTimezoneOffset(timezone, new Date(REFERENCE)) - systemOffset) / HOUR;
  return ((lead % 24) + 24) % 24;
}

/**
 * A timezone whose wall clock is about half a day away from the system one, whatever
 * timezone the tests run in. Tests use it as `settings.timezone` so that code reading
 * the system timezone gives a different day or hour than code reading the setting.
 */
export const OTHER_TZ = CANDIDATES.reduce((best, tz) =>
  Math.abs(leadOverSystem(tz) - 12) < Math.abs(leadOverSystem(best) - 12) ? tz : best,
);

// The three candidates leave at most a 4.5h gap around 12h. Tests rely on that margin
// (e.g. 7 AM there is past 8 AM here), so fail loudly rather than pass vacuously.
if (Math.abs(leadOverSystem(OTHER_TZ) - 12) > 4.5) {
  throw new Error(`No test timezone far enough from the system one (picked ${OTHER_TZ})`);
}
