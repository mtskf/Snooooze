import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fromZonedTime } from "date-fns-tz";
import { formatDay, formatRepeat, formatRestoreTime, formatTime, getHostname } from "./formatUtils";
import { OTHER_TZ } from "../test/timezones";

// Cases built from system-local dates read them in the system timezone.
const SYSTEM_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

describe("formatUtils", () => {
  describe("formatDay", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns 'Today' for current date", () => {
      vi.setSystemTime(new Date(2024, 0, 15, 10, 0, 0));
      const today = new Date(2024, 0, 15);
      expect(formatDay(today, SYSTEM_TZ)).toBe("Today");
    });

    it("returns 'Tomorrow' for next day", () => {
      vi.setSystemTime(new Date(2024, 0, 15, 10, 0, 0));
      const tomorrow = new Date(2024, 0, 16);
      expect(formatDay(tomorrow, SYSTEM_TZ)).toBe("Tomorrow");
    });

    it("returns formatted date for other days", () => {
      vi.setSystemTime(new Date(2024, 0, 15, 10, 0, 0));
      const futureDate = new Date(2024, 0, 20);
      const result = formatDay(futureDate, SYSTEM_TZ);
      // Should include weekday, month, and day
      expect(result).toContain("Saturday");
      expect(result).toContain("January");
      expect(result).toContain("20");
    });

    it("handles midnight edge case", () => {
      vi.setSystemTime(new Date(2024, 0, 15, 0, 0, 0));
      const today = new Date(2024, 0, 15, 23, 59, 59);
      expect(formatDay(today, SYSTEM_TZ)).toBe("Today");
    });

    it("handles year boundary", () => {
      vi.setSystemTime(new Date(2024, 11, 31, 10, 0, 0));
      const tomorrow = new Date(2025, 0, 1);
      expect(formatDay(tomorrow, SYSTEM_TZ)).toBe("Tomorrow");
    });

    it("handles DST transition (spring forward)", () => {
      // March 10, 2024 at 2 AM DST begins (in most US timezones)
      vi.setSystemTime(new Date(2024, 2, 10, 1, 0, 0));
      const today = new Date(2024, 2, 10, 3, 0, 0); // After DST transition
      expect(formatDay(today, SYSTEM_TZ)).toBe("Today");
    });

    it("handles DST transition (fall back)", () => {
      // November 3, 2024 at 2 AM DST ends (in most US timezones)
      vi.setSystemTime(new Date(2024, 10, 3, 1, 0, 0));
      const today = new Date(2024, 10, 3, 1, 30, 0);
      expect(formatDay(today, SYSTEM_TZ)).toBe("Today");
    });

    it("ignores time component when comparing dates", () => {
      vi.setSystemTime(new Date(2024, 0, 15, 23, 59, 0));
      const todayMorning = new Date(2024, 0, 15, 0, 0, 0);
      const todayEvening = new Date(2024, 0, 15, 23, 59, 59);
      expect(formatDay(todayMorning, SYSTEM_TZ)).toBe("Today");
      expect(formatDay(todayEvening, SYSTEM_TZ)).toBe("Today");
    });
  });

  describe("in a timezone other than the system one", () => {
    // Midnight starting Jan 16 in OTHER_TZ; the system clock then reads mid-day.
    const midnight = fromZonedTime(new Date(2024, 0, 16), OTHER_TZ);

    afterEach(() => {
      vi.useRealTimers();
    });

    it("decides Today and Tomorrow by the calendar date in that timezone", () => {
      vi.useFakeTimers();
      vi.setSystemTime(midnight.getTime() - 3600000); // 11 PM Jan 15 there

      expect(formatDay(new Date(midnight.getTime() - 1800000), OTHER_TZ)).toBe("Today");
      expect(formatDay(new Date(midnight.getTime() + 3600000), OTHER_TZ)).toBe("Tomorrow");
    });

    it("rolls Tomorrow over a month end in that timezone", () => {
      vi.useFakeTimers();
      vi.setSystemTime(fromZonedTime(new Date(2024, 0, 31, 23, 0), OTHER_TZ));

      expect(formatDay(fromZonedTime(new Date(2024, 1, 1, 1, 0), OTHER_TZ), OTHER_TZ)).toBe("Tomorrow");
    });

    it("names other days by their date in that timezone", () => {
      vi.useFakeTimers();
      vi.setSystemTime(Date.UTC(2024, 0, 1));

      // Both are Friday Jan 19 there; the system clock puts them on different days.
      for (const hour of [0, 23]) {
        const result = formatDay(fromZonedTime(new Date(2024, 0, 19, hour, 30), OTHER_TZ), OTHER_TZ);
        expect(result).toContain("Friday");
        expect(result).toContain("19");
      }
    });

    it("shows the wall time in that timezone", () => {
      expect(formatTime(midnight.getTime(), OTHER_TZ)).toMatch(/^12:00\s*AM/i);
    });
  });

  describe("formatTime", () => {
    it("formats morning time correctly", () => {
      const timestamp = new Date(2024, 0, 15, 8, 30, 0).getTime();
      const result = formatTime(timestamp, SYSTEM_TZ);
      expect(result).toMatch(/8:30\s*AM/i);
    });

    it("formats afternoon time correctly", () => {
      const timestamp = new Date(2024, 0, 15, 14, 45, 0).getTime();
      const result = formatTime(timestamp, SYSTEM_TZ);
      expect(result).toMatch(/2:45\s*PM/i);
    });

    it("formats midnight correctly", () => {
      const timestamp = new Date(2024, 0, 15, 0, 0, 0).getTime();
      const result = formatTime(timestamp, SYSTEM_TZ);
      expect(result).toMatch(/12:00\s*AM/i);
    });

    it("formats noon correctly", () => {
      const timestamp = new Date(2024, 0, 15, 12, 0, 0).getTime();
      const result = formatTime(timestamp, SYSTEM_TZ);
      expect(result).toMatch(/12:00\s*PM/i);
    });

    it("uses 12-hour format without leading zeros", () => {
      const timestamp1 = new Date(2024, 0, 15, 1, 0, 0).getTime();
      const timestamp13 = new Date(2024, 0, 15, 13, 0, 0).getTime();
      const result1 = formatTime(timestamp1, SYSTEM_TZ);
      const result13 = formatTime(timestamp13, SYSTEM_TZ);
      // Should be "1:00 AM" not "01:00 AM"
      expect(result1).toMatch(/^1:00\s*AM/i);
      // Should be "1:00 PM" not "01:00 PM"
      expect(result13).toMatch(/^1:00\s*PM/i);
    });

    it("always includes minutes with 2 digits", () => {
      const timestamp = new Date(2024, 0, 15, 9, 5, 0).getTime();
      const result = formatTime(timestamp, SYSTEM_TZ);
      // Should be "9:05 AM" not "9:5 AM"
      expect(result).toMatch(/9:05\s*AM/i);
    });

    it("handles 11:59 PM edge case", () => {
      const timestamp = new Date(2024, 0, 15, 23, 59, 0).getTime();
      const result = formatTime(timestamp, SYSTEM_TZ);
      expect(result).toMatch(/11:59\s*PM/i);
    });
  });

  describe("getHostname", () => {
    it("extracts hostname from valid URL", () => {
      expect(getHostname("https://example.com/path")).toBe("example.com");
      expect(getHostname("https://www.google.com")).toBe("www.google.com");
    });

    it("handles URL with port", () => {
      expect(getHostname("http://localhost:3000")).toBe("localhost");
    });

    it("handles URL with authentication", () => {
      expect(getHostname("https://user:pass@example.com")).toBe("example.com");
    });

    it("returns 'Unknown' for undefined", () => {
      expect(getHostname(undefined)).toBe("Unknown");
    });

    it("returns 'Unknown' for empty string", () => {
      expect(getHostname("")).toBe("Unknown");
    });

    it("returns 'Unknown' for invalid URL", () => {
      expect(getHostname("not-a-url")).toBe("Unknown");
      expect(getHostname("://missing-protocol")).toBe("Unknown");
    });

    it("handles chrome:// URLs", () => {
      expect(getHostname("chrome://extensions")).toBe("extensions");
    });

    it("handles file:// URLs", () => {
      const result = getHostname("file:///path/to/file.html");
      expect(result).toBe("");
    });

    it("handles URLs with special characters in hostname", () => {
      expect(getHostname("https://sub-domain.example.com")).toBe(
        "sub-domain.example.com"
      );
      expect(getHostname("https://my_site.example.com")).toBe(
        "my_site.example.com"
      );
    });

    it("returns 'Unknown' for URLs with spaces", () => {
      expect(getHostname("https://example .com")).toBe("Unknown");
      expect(getHostname("not a url at all")).toBe("Unknown");
    });

    it("handles data: URLs", () => {
      // data: URLs have empty hostname
      expect(getHostname("data:text/html,<h1>Test</h1>")).toBe("");
    });

    it("handles about:blank and chrome special pages", () => {
      // about: URLs have empty hostname
      expect(getHostname("about:blank")).toBe("");
      expect(getHostname("chrome-extension://abcdef123456")).toBe(
        "abcdef123456"
      );
    });

    it("handles URLs with query parameters", () => {
      expect(getHostname("https://example.com?foo=bar&baz=qux")).toBe(
        "example.com"
      );
    });

    it("handles URLs with hash fragments", () => {
      expect(getHostname("https://example.com#section")).toBe("example.com");
      expect(getHostname("https://example.com/path#section?query=1")).toBe(
        "example.com"
      );
    });

    it("handles internationalized domain names (IDN)", () => {
      // Punycode representation
      expect(getHostname("https://xn--n3h.com")).toBe("xn--n3h.com");
    });

    describe("security - ReDoS prevention", () => {
      it("returns 'Unknown' for URLs exceeding 2048 characters", () => {
        // Create a URL that exceeds the RFC 2616 recommended limit
        const longUrl = "http://example.com/" + "a".repeat(2100);
        expect(getHostname(longUrl)).toBe("Unknown");
      });

      it("handles URLs exactly at 2048 character limit", () => {
        // Create a URL with exactly 2048 characters
        const padding = "a".repeat(2048 - "http://example.com/".length);
        const maxLengthUrl = "http://example.com/" + padding;
        expect(maxLengthUrl.length).toBe(2048);
        // Should still process (at the limit, not over)
        expect(getHostname(maxLengthUrl)).toBe("example.com");
      });

      it("returns 'Unknown' for extremely long URLs (10000+ chars)", () => {
        const veryLongUrl = "http://example.com/" + "a".repeat(10000);
        expect(getHostname(veryLongUrl)).toBe("Unknown");
      });

      it("handles URL length check before parsing", () => {
        // Verify that length check happens before URL parsing to prevent ReDoS
        const longInvalidUrl = "not-a-url" + "x".repeat(3000);
        // Should return "Unknown" due to length, not parsing error
        expect(getHostname(longInvalidUrl)).toBe("Unknown");
      });
    });
  });
});

describe("formatRepeat", () => {
  it.each([
    [[0, 1, 2, 3, 4, 5, 6], "Every day"],
    [[1, 2, 3, 4, 5], "Every weekday"],
    [[1], "Every Monday"],
    [[0], "Every Sunday"],
    [[1, 3], "Every Mon, Wed"],
    [[0, 6], "Every Sun, Sat"],
  ])("formats %j as %s", (days, text) => {
    expect(formatRepeat({ days, minute: 540 })).toBe(text);
  });
});

describe("formatRestoreTime", () => {
  // Monday 2026-01-05, 10:00 UTC
  const now = Date.UTC(2026, 0, 5, 10, 0);

  it.each([
    ["the time alone later today", Date.UTC(2026, 0, 5, 11, 0), /^11:00\sAM$/],
    ["the weekday within the next six days", Date.UTC(2026, 0, 6, 8, 0), /^Tue 8:00\sAM$/],
    ["the weekday six days ahead", Date.UTC(2026, 0, 11, 8, 0), /^Sun 8:00\sAM$/],
    ["the date a week or more ahead, where a weekday would be ambiguous", Date.UTC(2026, 0, 12, 8, 0), /^Jan 12, 8:00\sAM$/],
  ])("shows %s", (_label, t, text) => {
    expect(formatRestoreTime(t, "UTC", now, "en-US")).toMatch(text);
  });

  it("reads both the day and the time in the given timezone", () => {
    // 19:00 Monday in Tokyo; 23:30Z is 8:30 Tuesday there
    expect(formatRestoreTime(Date.UTC(2026, 0, 5, 23, 30), "Asia/Tokyo", now, "en-US")).toMatch(/^Tue 8:30\sAM$/);
  });

  it("follows the locale it is given", () => {
    expect(formatRestoreTime(Date.UTC(2026, 0, 12, 8, 0), "UTC", now, "en-GB")).toMatch(/^12 Jan, 8:00\sam$/);
  });
});
