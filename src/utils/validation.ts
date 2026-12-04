import type { Repeat, Settings, SnoozedItemV2, ValidationResult } from '../types';
import { RESTORABLE_PROTOCOLS } from './constants';
import { parseClock, resolveTimezone } from './timeUtils';

// Chrome's own URL length limit; a longer URL could not be opened anyway
const MAX_URL_LENGTH = 2 * 1024 * 1024;

/**
 * Validates if a URL is restorable (valid format, allowlisted protocol, within Chrome's length limit)
 */
export function isRestorableUrl(url: unknown): url is string {
  // Length first: stored items are checked on every read, so skip parsing oversized values
  if (typeof url !== 'string' || url.trim() === '' || url.length > MAX_URL_LENGTH) {
    return false;
  }
  try {
    const { protocol } = new URL(url);
    return RESTORABLE_PROTOCOLS.some(p => p === protocol);
  } catch {
    return false;
  }
}

// Largest time value a Date can hold (ECMAScript spec)
const MAX_DATE_MS = 8_640_000_000_000_000;

/**
 * A popTime the extension can store and restore: a non-negative integer Date time value.
 * Safe integers stringify to plain decimal, so String(popTime) is a schedule key that
 * popCheck's parseInt reads back unchanged, and new Date(popTime).getTime() === popTime.
 */
export function isValidPopTime(t: unknown): t is number {
  return Number.isSafeInteger(t) && (t as number) >= 0 && (t as number) <= MAX_DATE_MS;
}

/** A non-null, non-array object */
export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const isDayOfWeek = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6;

/** A repeat rule: weekdays 0-6 ascending and unique (at least one), minute 0-1439 */
export function isValidRepeat(v: unknown): v is Repeat {
  if (!isPlainObject(v) || !Array.isArray(v.days) || v.days.length === 0) return false;
  const daysOk = v.days.every((d: unknown, i: number, days: unknown[]) =>
    isDayOfWeek(d) && (i === 0 || (d as number) > (days[i - 1] as number))
  );
  return daysOk && Number.isInteger(v.minute) && (v.minute as number) >= 0 && (v.minute as number) < 1440;
}

/**
 * Required fields for a valid tab entry
 */
const REQUIRED_TAB_FIELDS = ['url', 'creationTime', 'popTime'] as const;

/**
 * Validates a single tab entry, including that its URL is restorable.
 * The URL check is here, not only at the entry points, so stored data saved before the
 * allowlist (0.3.5 and earlier, a blocklist) fails validation and is repaired on read.
 */
export function validateTabEntry(tab: unknown): ValidationResult {
  const errors: string[] = [];

  if (!tab || typeof tab !== 'object') {
    return { valid: false, errors: ['Tab entry is not an object'] };
  }

  const tabObj = tab as Record<string, unknown>;

  for (const field of REQUIRED_TAB_FIELDS) {
    if (!(field in tabObj)) {
      errors.push(`Missing required field: ${field}`);
    }
  }

  // `in`: an empty or non-string url must fail too
  if ('url' in tabObj && !isRestorableUrl(tabObj.url)) {
    errors.push('url is not restorable');
  }

  if (tabObj.creationTime !== undefined && typeof tabObj.creationTime !== 'number') {
    errors.push('creationTime must be a number');
  }

  // `in`, not `!== undefined`: an own popTime set to undefined must fail too
  if ('popTime' in tabObj && typeof tabObj.popTime !== 'number') {
    errors.push('popTime must be a number');
  } else if ('popTime' in tabObj && !isValidPopTime(tabObj.popTime)) {
    errors.push('popTime must be a valid timestamp');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates the V2 storage structure.
 * item.popTime is the source of truth; schedule is an index of it, so each item must be
 * listed exactly once, under the key String(item.popTime).
 */
export function validateSnoozedTabsV2(v2Data: unknown): ValidationResult {
  const errors: string[] = [];

  if (!v2Data || typeof v2Data !== 'object') {
    return { valid: false, errors: ['V2 Data is not an object'] };
  }

  const data = v2Data as Record<string, unknown>;

  if (!isPlainObject(data.items)) {
    errors.push('Missing items object');
  }
  if (!isPlainObject(data.schedule)) {
    errors.push('Missing schedule object');
  }

  if (errors.length > 0) return { valid: false, errors };

  const items = data.items as Record<string, unknown>;
  const schedule = data.schedule as Record<string, unknown>;

  // Validate Items
  for (const id in items) {
    if (!items[id] || typeof items[id] !== 'object') {
      errors.push(`Invalid item at ${id}`);
      continue;
    }
    const entryResult = validateTabEntry(items[id]);
    if (!entryResult.valid) {
      errors.push(`Invalid item ${id}: ${entryResult.errors.join(', ')}`);
    }
    const item = items[id] as Record<string, unknown>;
    // Not in validateTabEntry: normalizeItem uses that as its gate, and a bad repeat must
    // only be dropped (the tab kept as a one-shot), never cost the tab
    if (item.repeat !== undefined && !isValidRepeat(item.repeat)) {
      errors.push(`Invalid repeat on item ${id}`);
    }
    if (item.id !== id) {
      // Don't interpolate item.id: an arbitrary stored value can throw on string conversion
      errors.push(`ID Validation Mismatch: key ${id}`);
    }
  }

  // Validate Schedule (a Map, so IDs like "constructor" don't hit Object.prototype)
  const listedCount = new Map<string, number>();
  for (const time in schedule) {
    const ids = schedule[time];
    if (!Array.isArray(ids)) {
      errors.push(`Schedule at ${time} is not an array`);
      continue;
    }
    ids.forEach((id: unknown) => {
      // Check the type first: a non-string entry can throw when used as a key or in a message
      if (typeof id !== 'string') {
        errors.push(`Schedule at ${time} has a non-string entry`);
        return;
      }
      const item = Object.hasOwn(items, id) ? items[id] as Record<string, unknown> : undefined;
      if (!item) {
        errors.push(`Schedule references missing item ID: ${id} at time ${time}`);
        return;
      }
      listedCount.set(id, (listedCount.get(id) ?? 0) + 1);
      // isValidPopTime first: String() on an arbitrary stored value can throw
      if (!isValidPopTime(item.popTime) || String(item.popTime) !== time) {
        errors.push(`Item ${id} is not scheduled at its popTime (found at ${time})`);
      }
    });
  }

  for (const id in items) {
    const count = listedCount.get(id) ?? 0;
    if (count !== 1) {
      errors.push(`Item ${id} is listed ${count} times in the schedule`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Whether the list may show this favicon: https: or chrome-extension: only. data: and other
 * schemes are blocked (XSS), and http: so the request is never sent in plaintext; the privacy
 * policy (docs/privacy.html) describes this request, so keep the two in sync. Storage keeps only
 * these favicons: anything else is never shown, and a data: URI can be larger than the rest of the item.
 */
export function isDisplayableFavicon(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    return ['https:', 'chrome-extension:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

// Generous for any real page title; a longer one is cut, not rejected
const MAX_TITLE_LENGTH = 1000;

/**
 * Rebuilds a stored or imported item from its known fields, so unknown fields and wrongly
 * typed optional fields never reach the page (an object title crashes React rendering).
 * Returns null when the item cannot be restored; a bad optional field is dropped instead,
 * so the tab is kept.
 */
export function normalizeItem(raw: unknown): SnoozedItemV2 | null {
  if (!isPlainObject(raw) || !validateTabEntry(raw).valid) return null;
  const { id, url, title, favicon, groupId, index, repeat } = raw;
  if (typeof id !== 'string') return null;

  const item: SnoozedItemV2 = {
    id,
    url: url as string, // checked by validateTabEntry
    creationTime: raw.creationTime as number,
    popTime: raw.popTime as number,
  };
  if (typeof title === 'string') item.title = title.slice(0, MAX_TITLE_LENGTH);
  if (favicon === null || isDisplayableFavicon(favicon)) item.favicon = favicon;
  if (typeof groupId === 'string' || groupId === null) item.groupId = groupId;
  if (Number.isFinite(index)) item.index = index as number;
  if (isValidRepeat(repeat)) item.repeat = { days: [...repeat.days], minute: repeat.minute };
  return item;
}

interface SanitizedV2Data {
  items: Record<string, SnoozedItemV2>;
  schedule: Record<string, string[]>;
}

/**
 * Derives the schedule index from item popTimes (IDs in item insertion order)
 */
export function buildSchedule(items: Record<string, SnoozedItemV2>): Record<string, string[]> {
  const schedule: Record<string, string[]> = {};
  for (const id of Object.keys(items)) {
    const key = String(items[id].popTime);
    (schedule[key] ??= []).push(id);
  }
  return schedule;
}

/**
 * Sanitizes V2 storage data: keeps valid items (normalized) and rebuilds the schedule from them.
 * The stored schedule is not trusted, so an item survives even if its bucket was broken.
 */
export function sanitizeSnoozedTabsV2(v2Data: unknown): SanitizedV2Data {
  if (!isPlainObject(v2Data) || !isPlainObject(v2Data.items)) {
    return { items: {}, schedule: {} };
  }

  // Null prototype: any stored ID, even "__proto__", stays an own entry
  const items: Record<string, SnoozedItemV2> = Object.create(null);
  for (const [id, raw] of Object.entries(v2Data.items)) {
    const item = normalizeItem(raw);
    if (item?.id === id) items[id] = item;
  }

  return { items, schedule: buildSchedule(items) };
}

const SETTING_CHECKS: Record<keyof Settings, (v: unknown) => boolean> = {
  'start-day': v => parseClock(v) !== null,
  'end-day': v => parseClock(v) !== null,
  'week-begin': isDayOfWeek,
  'weekend-begin': isDayOfWeek,
  // resolveTimezone returns its input only for a zone Intl knows
  timezone: v => typeof v === 'string' && resolveTimezone(v) === v,
  shortcuts: v => isPlainObject(v) && Object.values(v).every(
    keys => Array.isArray(keys) && keys.every(k => typeof k === 'string')
  ),
  appearance: v => v === 'default' || v === 'vivid' || v === 'heatmap',
};

/**
 * Validates a partial settings update: every key must be a known setting with a valid value.
 */
export function validateSettingsPatch(patch: unknown): ValidationResult {
  if (!isPlainObject(patch)) return { valid: false, errors: ['Settings must be an object'] };
  const errors = Object.entries(patch)
    .filter(([key, value]) => !Object.hasOwn(SETTING_CHECKS, key) || !SETTING_CHECKS[key as keyof Settings](value))
    .map(([key]) => `Invalid setting: ${key}`);
  return { valid: errors.length === 0, errors };
}
