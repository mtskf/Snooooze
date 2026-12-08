import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { fromZonedTime } from 'date-fns-tz';
import { computeTime, resolveTimezone, settingMinutes, nextOccurrence, wallTimeToInstant } from './timeUtils';
import { DEFAULT_SETTINGS } from './constants';
import { getSettingsWithDefaults } from './settingsHelper';
import { OTHER_TZ } from '../test/timezones';

// Helper to get mocked chrome.storage.local.get
const getStorageMock = () => chrome.storage.local.get as Mock;

// computeTime as the Popup calls it: with the stored settings (merged with defaults) and the clock now
async function getTime(timeName: string): Promise<Date | undefined> {
  const time = computeTime(timeName, await getSettingsWithDefaults(), Date.now());
  return time === undefined ? undefined : new Date(time);
}

describe('timeUtils', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Default mock for chrome.storage.local.get to return empty object (using defaults)
    // or you can return specific settings
    getStorageMock().mockResolvedValue({});

    // Mock system time to a fixed point if needed,
    // but getTime uses new Date(), so we might need useFakeTimers
    vi.useFakeTimers();
    // Set a fixed date: 2024-01-15 (Monday) 10:00 AM
    const date = new Date(2024, 0, 15, 10, 0, 0);
    vi.setSystemTime(date);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('getTime', () => {
    it('should calculate later-today correctly (default +1 hour)', async () => {
      const result = await getTime('later-today');
      // 10:00 -> 11:00
      expect(result!.getHours()).toBe(11);
      expect(result!.getDate()).toBe(15);
    });

    it('adds one real hour for later-today, even when the clock falls back', async () => {
      // 1:30:45 EDT on the day New York leaves summer time; 01:00-02:00 repeats.
      // A wall-clock +1h lands on 2:30 EST, which is two real hours later.
      getStorageMock().mockResolvedValue({ settings: { timezone: 'America/New_York' } });
      const now = new Date('2024-11-03T05:30:45Z');
      vi.setSystemTime(now);

      const result = await getTime('later-today');

      expect(result!.toISOString()).toBe('2024-11-03T06:30:00.000Z');
    });

    it('should calculate tomorrow correctly (8:00 AM)', async () => {
      // getTime internally calls getSettings which defaults start-day to 8:00 AM
      const result = await getTime('tomorrow');
      expect(result!.getDate()).toBe(16); // 15 + 1
      expect(result!.getHours()).toBe(8);
    });

    it('should calculate this-evening correctly', async () => {
        // Mock time to morning 10AM. "This Evening" default is 5:00 PM (17:00)
        const result = await getTime('this-evening');
        expect(result!.getDate()).toBe(15);
        expect(result!.getHours()).toBe(17);
    });

    // A corrupt time setting must not yield an Invalid Date: snooze would reject every tab
    it.each([
      ['garbage'],
      ['25:00 AM'],
      ['8:75 AM'],
      ['8:00'],
      [42],
    ])('falls back to default start-day/end-day for corrupt setting %p', async (bad) => {
      getStorageMock().mockResolvedValue({ settings: { 'start-day': bad, 'end-day': bad } });

      const tomorrow = await getTime('tomorrow');
      expect(tomorrow!.getHours()).toBe(8);
      expect(tomorrow!.getMinutes()).toBe(0);

      const evening = await getTime('this-evening');
      expect(evening!.getHours()).toBe(17);
      expect(evening!.getMinutes()).toBe(0);
    });

    it('should return end-day time for this-evening even when past end-day (visibility handled by UI)', async () => {
        // Set time to 19:00 (7 PM) - past end-day
        vi.setSystemTime(new Date(2024, 0, 15, 19, 0, 0));

        // Now returns end-day time (17:00). UI hides this option when past end-day.
        const result = await getTime('this-evening');
        expect(result!.getHours()).toBe(17);
        expect(result!.getDate()).toBe(15);
    });

    it('should return today for tomorrow when current time is before start-day (early morning)', async () => {
        // Set time to 3:00 AM - before default start-day (8:00 AM)
        vi.setSystemTime(new Date(2024, 0, 15, 3, 0, 0));

        const result = await getTime('tomorrow');
        // Should stay on same date (15) since it's early morning
        expect(result!.getDate()).toBe(15);
        expect(result!.getHours()).toBe(8);
    });

    it('returns today for tomorrow when the start-day minutes are still ahead', async () => {
        // 8:15 is in start-day's hour but before 8:30, so today's 8:30 is still to come.
        getStorageMock().mockResolvedValue({ settings: { 'start-day': '8:30 AM' } });
        vi.setSystemTime(new Date(2024, 0, 15, 8, 15, 0));

        const result = await getTime('tomorrow');
        expect(result!.getDate()).toBe(15);
        expect(result!.getHours()).toBe(8);
        expect(result!.getMinutes()).toBe(30);
    });

    it('should return tomorrow for tomorrow when current time is after start-day', async () => {
        // Set time to 10:00 AM - after default start-day (8:00 AM)
        vi.setSystemTime(new Date(2024, 0, 15, 10, 0, 0));

        const result = await getTime('tomorrow');
        // Should be next day (16)
        expect(result!.getDate()).toBe(16);
        expect(result!.getHours()).toBe(8);
    });

    it('should return next Saturday for this-weekend when called on Saturday', async () => {
        // Set time to Saturday 2024-01-13 10:00 AM
        vi.setSystemTime(new Date(2024, 0, 13, 10, 0, 0)); // Saturday

        const result = await getTime('this-weekend');
        // daysToNextDay(6, 6) = 7 (next Saturday)
        // 13 + 7 = 20
        expect(result!.getDate()).toBe(20);
        expect(result!.getHours()).toBe(8); // start-day
    });

    it('should return next Saturday for this-weekend when called on Sunday', async () => {
        // Set time to Sunday 2024-01-14 10:00 AM
        vi.setSystemTime(new Date(2024, 0, 14, 10, 0, 0)); // Sunday

        const result = await getTime('this-weekend');
        // daysToNextDay(0, 6) = 6 (Saturday is 6 days away from Sunday)
        // 14 + 6 = 20
        expect(result!.getDate()).toBe(20);
        expect(result!.getHours()).toBe(8); // start-day
    });

    it('should return next Monday for next-monday', async () => {
        // Set time to Wednesday 2024-01-17
        vi.setSystemTime(new Date(2024, 0, 17, 10, 0, 0));
        const result = await getTime('next-monday');
        expect(result!.getDay()).toBe(1);
        expect(result!.getHours()).toBe(8);
    });

    it('should return in-a-week by adding 7 days', async () => {
        vi.setSystemTime(new Date(2024, 0, 15, 10, 0, 0));
        const result = await getTime('in-a-week');
        expect(result!.getDate()).toBe(22);
    });

    it('should return in-a-month by adding one month', async () => {
        vi.setSystemTime(new Date(2024, 0, 31, 10, 0, 0));
        const result = await getTime('in-a-month');
        expect(result!.getMonth()).toBe(1);
    });

    it('returns undefined for pick-date', async () => {
        const result = await getTime('pick-date');
        expect(result).toBeUndefined();
    });

    it('should fallback to DEFAULT_SETTINGS when getSettings fails', async () => {
      // Mock chrome.storage.local.get to reject (simulating API failure)
      getStorageMock().mockRejectedValue(new Error('Storage API failed'));

      // Should still work and use DEFAULT_SETTINGS
      const result = await getTime('tomorrow');

      // Should use default start-day (8:00 AM) from DEFAULT_SETTINGS
      expect(result!.getHours()).toBe(8);
      expect(result!.getDate()).toBe(16); // tomorrow
    });

    it('should use system timezone when getSettings fails', async () => {
      // Mock chrome.storage.local.get to reject
      getStorageMock().mockRejectedValue(new Error('Storage API failed'));

      // Should still calculate time correctly using system timezone
      // (later-today is timezone-free, so use an option that reads the wall clock)
      const result = await getTime('this-evening');

      // Default end-day, 5 PM, in the system timezone
      expect(result!.getHours()).toBe(17);
      expect(result!.getDate()).toBe(15);
    });
  });

  // Node re-reads TZ when it is assigned, so one test can play several hosts.
  describe('getTime on hosts in other timezones', () => {
    const HOSTS = ['UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Australia/Melbourne', 'Asia/Kolkata'];

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    // Settings zone New York; "Tomorrow" lands on a DST change day. Expected = what Pick Date
    // gives for that date (wallTimeToInstant), whose rule is pinned literally below.
    it.each([
      ['a fold (01:30 repeats)', '1:30 AM', Date.UTC(2026, 9, 31, 14, 0), [2026, 11, 1, 90], Date.UTC(2026, 10, 1, 5, 30)],
      ['a gap (02:30 is skipped)', '2:30 AM', Date.UTC(2026, 2, 7, 15, 0), [2026, 3, 8, 150], Date.UTC(2026, 2, 8, 7, 30)],
    ] as const)('gives Tomorrow the Pick Date instant across %s', async (_label, startDay, now, [y, m, d, minute], expected) => {
      getStorageMock().mockResolvedValue({ settings: { timezone: 'America/New_York', 'start-day': startDay } });
      vi.setSystemTime(now);

      for (const host of HOSTS) {
        vi.stubEnv('TZ', host);
        const result = await getTime('tomorrow');
        expect({ host, at: result!.getTime() }).toEqual({ host, at: expected });
        expect(result!.getTime()).toBe(wallTimeToInstant(y, m, d, minute, 'America/New_York'));
      }
    });

    // Each preset landing on a DST change day, with a literal instant. Wall times that fall in
    // the New York gap (2026-03-08 02:30) are shifted forward to 03:30 EDT (07:30Z).
    it.each([
      ['this-evening', {}, Date.UTC(2026, 2, 8, 5, 30), Date.UTC(2026, 2, 8, 7, 30)],
      ['this-weekend', { 'weekend-begin': 0 }, Date.UTC(2026, 2, 7, 15, 0), Date.UTC(2026, 2, 8, 7, 30)],
      ['next-monday', {}, Date.UTC(2026, 2, 5, 15, 0), Date.UTC(2026, 2, 9, 6, 30)],
      ['in-a-week', {}, Date.UTC(2026, 2, 1, 15, 0), Date.UTC(2026, 2, 8, 7, 30)],
      ['in-a-month', {}, Date.UTC(2026, 1, 8, 15, 0), Date.UTC(2026, 2, 8, 7, 30)],
    ] as const)('gives %s the same literal instant on any host', async (preset, extra, now, expected) => {
      getStorageMock().mockResolvedValue({
        settings: { timezone: 'America/New_York', 'start-day': '2:30 AM', 'end-day': '2:30 AM', ...extra },
      });
      vi.setSystemTime(now);

      for (const host of HOSTS) {
        vi.stubEnv('TZ', host);
        expect({ host, at: (await getTime(preset))!.getTime() }).toEqual({ host, at: expected });
      }
    });

    it('gives next-monday the same literal instant on any host across a Monday gap', async () => {
      // Tehran skipped 00:00-00:59 on Monday 2021-03-22: 00:30 is shifted to 01:30 +0430 (21:00Z).
      getStorageMock().mockResolvedValue({ settings: { timezone: 'Asia/Tehran', 'start-day': '12:30 AM' } });
      vi.setSystemTime(Date.UTC(2021, 2, 19, 8, 0)); // Friday

      for (const host of HOSTS) {
        vi.stubEnv('TZ', host);
        expect({ host, at: (await getTime('next-monday'))!.getTime() }).toEqual({ host, at: Date.UTC(2021, 2, 21, 21, 0) });
      }
    });

    it('takes the earlier reading when a preset lands in a fold', async () => {
      getStorageMock().mockResolvedValue({ settings: { timezone: 'Australia/Melbourne', 'start-day': '2:30 AM' } });
      vi.setSystemTime(Date.UTC(2026, 2, 29, 3, 0)); // Sun 2026-03-29; 02:30 repeats on 04-05

      for (const host of HOSTS) {
        vi.stubEnv('TZ', host);
        expect({ host, at: (await getTime('in-a-week'))!.getTime() }).toEqual({ host, at: Date.UTC(2026, 3, 4, 15, 30) });
      }
    });

    it('moves Tomorrow to the next day once today\'s start-day instant has passed, even inside a fold', async () => {
      // 02:15 AEST, the second pass through the repeated hour: the wall clock is before 02:30,
      // but 02:30 (earlier reading, 15:30Z) is already 45 minutes past.
      getStorageMock().mockResolvedValue({ settings: { timezone: 'Australia/Melbourne', 'start-day': '2:30 AM' } });
      vi.setSystemTime(Date.UTC(2026, 3, 4, 16, 15));

      for (const host of HOSTS) {
        vi.stubEnv('TZ', host);
        expect({ host, at: (await getTime('tomorrow'))!.getTime() }).toEqual({ host, at: Date.UTC(2026, 3, 5, 16, 30) });
      }
    });

    it('keeps Tomorrow on today while start-day is still ahead, even when the settings wall time is absent on the host', async () => {
      // UTC reads 2026-03-08 02:15 at that instant. As a host-local New York Date that wall time
      // falls in the host's gap and becomes 03:15, past start-day.
      vi.stubEnv('TZ', 'America/New_York');
      getStorageMock().mockResolvedValue({ settings: { timezone: 'UTC', 'start-day': '2:30 AM' } });
      vi.setSystemTime(Date.UTC(2026, 2, 8, 2, 15));

      expect((await getTime('tomorrow'))!.getTime()).toBe(Date.UTC(2026, 2, 8, 2, 30));
    });
  });

  describe('computeTime', () => {
    const settings = { ...DEFAULT_SETTINGS, timezone: 'UTC' };

    it('works from the settings and clock it is given, without reading storage', () => {
      // 07:00 UTC on Monday 2026-01-05: start-day 8:00 is still ahead, so Tomorrow is this morning
      const now = Date.UTC(2026, 0, 5, 7, 0);

      expect(computeTime('tomorrow', settings, now)).toBe(Date.UTC(2026, 0, 5, 8, 0));
      expect(computeTime('later-today', settings, now)).toBe(Date.UTC(2026, 0, 5, 8, 0));
      expect(computeTime('pick-date', settings, now)).toBeUndefined();
      expect(getStorageMock()).not.toHaveBeenCalled();
    });

    it('gives only Later today, which needs no settings, a time before settings load', () => {
      const now = Date.UTC(2026, 0, 5, 7, 0, 30);

      expect(computeTime('later-today', null, now)).toBe(Date.UTC(2026, 0, 5, 8, 0));
      expect(computeTime('tomorrow', null, now)).toBeUndefined();
      expect(computeTime('pick-date', null, now)).toBeUndefined();
    });
  });

  describe('getTime with an unknown option', () => {
    it('returns now, even inside a fold', async () => {
      // 01:30 EST, the second pass through New York's repeated hour
      getStorageMock().mockResolvedValue({ settings: { timezone: 'America/New_York' } });
      vi.stubEnv('TZ', 'UTC');
      vi.setSystemTime(Date.UTC(2026, 10, 1, 6, 30));

      const result = await getTime('not-an-option');
      vi.unstubAllEnvs();

      expect(result!.getTime()).toBe(Date.UTC(2026, 10, 1, 6, 30));
    });
  });

  describe('getTime in-a-month', () => {
    it.each([
      ['a non-leap February', Date.UTC(2026, 0, 31, 10), Date.UTC(2026, 1, 28, 8)],
      ['a leap February', Date.UTC(2024, 0, 31, 10), Date.UTC(2024, 1, 29, 8)],
      ['the next year', Date.UTC(2026, 11, 31, 10), Date.UTC(2027, 0, 31, 8)],
    ])('clamps to the last day of the month (%s)', async (_label, now, expected) => {
      getStorageMock().mockResolvedValue({ settings: { timezone: 'UTC' } });
      vi.setSystemTime(now);

      expect((await getTime('in-a-month'))!.getTime()).toBe(expected);
    });
  });

  describe('getTime with a corrupt weekend-begin', () => {
    it.each(['garbage', 2.5, 7, -1, null])('uses the default Saturday for %s', async (value) => {
      getStorageMock().mockResolvedValue({ settings: { timezone: 'UTC', 'weekend-begin': value } });
      vi.setSystemTime(Date.UTC(2026, 2, 4, 10)); // Wednesday

      expect((await getTime('this-weekend'))!.getTime()).toBe(Date.UTC(2026, 2, 7, 8));
    });
  });

  describe('resolveTimezone', () => {
    const systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone;

    it('keeps a timezone Intl accepts', () => {
      expect(resolveTimezone('Pacific/Auckland')).toBe('Pacific/Auckland');
      expect(resolveTimezone('UTC')).toBe('UTC');
    });

    it.each([
      ['an unknown name', 'Not/A_Zone'],
      ['an empty string', ''],
      ['a non-string', 42],
      ['a missing value', undefined],
    ])('falls back to the system timezone for %s', (_label, value) => {
      expect(resolveTimezone(value)).toBe(systemTz);
    });
  });

  describe('getTime with a corrupt stored timezone', () => {
    it('computes times in the system timezone', async () => {
      getStorageMock().mockResolvedValue({ settings: { timezone: 'Not/A_Zone' } });

      const result = await getTime('tomorrow');

      // System-local 8 AM tomorrow (now is 10 AM Jan 15 system-local)
      expect(result!.getTime()).toBe(new Date(2024, 0, 16, 8, 0).getTime());
    });
  });

  describe('settingMinutes', () => {
    it('converts a 12-hour time to minutes since midnight', () => {
      expect(settingMinutes('8:00 AM', 'start-day')).toBe(8 * 60);
      expect(settingMinutes('9:30 AM', 'start-day')).toBe(9 * 60 + 30);
      expect(settingMinutes('6:30 PM', 'end-day')).toBe(18 * 60 + 30);
      expect(settingMinutes('12:00 AM', 'start-day')).toBe(0);
      expect(settingMinutes('12:00 PM', 'start-day')).toBe(12 * 60);
    });

    it('falls back to the default for its key when missing or malformed', () => {
      expect(DEFAULT_SETTINGS['start-day']).toBe('8:00 AM');
      expect(DEFAULT_SETTINGS['end-day']).toBe('5:00 PM');
      for (const bad of [null, undefined, '', 'garbage', '13:00 PM']) {
        expect(settingMinutes(bad, 'start-day')).toBe(8 * 60);
        expect(settingMinutes(bad, 'end-day')).toBe(17 * 60);
      }
    });
  });
});

// No DST change near these January 2024 dates in any OTHER_TZ candidate, so date-fns-tz
// gives the exact expected instant. 2024-01-15 is a Monday.
const at = (wall: string) => fromZonedTime(wall, OTHER_TZ).getTime();
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];

describe('nextOccurrence', () => {
  it('returns the same day when the time is still ahead', () => {
    expect(nextOccurrence({ days: ALL_DAYS, minute: 540 }, at('2024-01-15T08:00'), OTHER_TZ))
      .toBe(at('2024-01-15T09:00'));
  });

  it('skips to the next listed weekday', () => {
    expect(nextOccurrence({ days: WEEKDAYS, minute: 540 }, at('2024-01-19T10:00'), OTHER_TZ))
      .toBe(at('2024-01-22T09:00'));
  });

  it('is strictly after afterMs', () => {
    expect(nextOccurrence({ days: [1], minute: 540 }, at('2024-01-15T09:00'), OTHER_TZ))
      .toBe(at('2024-01-22T09:00'));
  });

  it('keeps the wall-clock time across a DST change', () => {
    // 2026-03-07 10:00 EST -> 2026-03-08 09:00 EDT: the offset changes, the wall time does not
    expect(nextOccurrence({ days: ALL_DAYS, minute: 540 }, Date.UTC(2026, 2, 7, 15, 0), 'America/New_York'))
      .toBe(Date.UTC(2026, 2, 8, 13, 0));
  });

  it('honours fromDate', () => {
    // Saturday 2026-03-14 picked, weekdays only: the first occurrence is Monday the 16th
    expect(nextOccurrence({ days: WEEKDAYS, minute: 540 }, Date.UTC(2026, 2, 1), 'UTC', '2026-03-14'))
      .toBe(Date.UTC(2026, 2, 16, 9, 0));
  });
});

describe('wallTimeToInstant', () => {
  const cases: [string, [number, number, number, number, string], number][] = [
    ['a New York gap, shifted forward', [2026, 3, 8, 150, 'America/New_York'], Date.UTC(2026, 2, 8, 7, 30)],
    ['a New York fold, earlier reading', [2026, 11, 1, 90, 'America/New_York'], Date.UTC(2026, 10, 1, 5, 30)],
    ['a plain New York summer time', [2026, 7, 1, 540, 'America/New_York'], Date.UTC(2026, 6, 1, 13, 0)],
    ['UTC', [2026, 3, 8, 150, 'UTC'], Date.UTC(2026, 2, 8, 2, 30)],
    ['a Melbourne fold', [2026, 4, 5, 150, 'Australia/Melbourne'], Date.UTC(2026, 3, 4, 15, 30)],
    ['a Chatham fold', [2026, 4, 5, 180, 'Pacific/Chatham'], Date.UTC(2026, 3, 4, 13, 15)],
    ['a Chatham gap', [2026, 9, 27, 180, 'Pacific/Chatham'], Date.UTC(2026, 8, 26, 14, 15)],
    ['an Auckland gap', [2026, 9, 27, 150, 'Pacific/Auckland'], Date.UTC(2026, 8, 26, 14, 30)],
  ];

  it.each(cases)('converts %s', (_label, args, expected) => {
    expect(wallTimeToInstant(...args)).toBe(expected);
  });

  describe('uses no host-zone Date API', () => {
    const LOCAL_GETTERS = ['getHours', 'getDate', 'getDay', 'getFullYear', 'getMonth', 'getMinutes', 'getTimezoneOffset'] as const;

    beforeEach(() => {
      for (const name of LOCAL_GETTERS) {
        vi.spyOn(Date.prototype, name).mockImplementation(() => {
          throw new Error(`host-zone ${name} called`);
        });
      }
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each(cases)('still converts %s', (_label, args, expected) => {
      expect(wallTimeToInstant(...args)).toBe(expected);
    });

    it('still finds the next occurrence', () => {
      expect(nextOccurrence({ days: ALL_DAYS, minute: 540 }, Date.UTC(2026, 2, 7, 15, 0), 'America/New_York'))
        .toBe(Date.UTC(2026, 2, 8, 13, 0));
      expect(nextOccurrence({ days: WEEKDAYS, minute: 540 }, Date.UTC(2026, 2, 1), 'UTC', '2026-03-14'))
        .toBe(Date.UTC(2026, 2, 16, 9, 0));
    });
  });
});
