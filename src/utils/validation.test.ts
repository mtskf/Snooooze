import { describe, it, expect } from 'vitest';
import {
  validateTabEntry,
  validateSnoozedTabsV2,
  sanitizeSnoozedTabsV2,
  isRestorableUrl,
  isValidRepeat,
  normalizeItem
} from './validation';

describe('validation', () => {
  describe('isRestorableUrl', () => {
    it('should accept valid http/https URLs', () => {
      expect(isRestorableUrl('https://example.com')).toBe(true);
      expect(isRestorableUrl('http://example.com')).toBe(true);
      expect(isRestorableUrl('https://example.com/path?query=1')).toBe(true);
    });

    it('should reject empty/whitespace strings', () => {
      expect(isRestorableUrl('')).toBe(false);
      expect(isRestorableUrl('   ')).toBe(false);
      expect(isRestorableUrl('\t\n')).toBe(false);
    });

    it('should reject non-string values', () => {
      expect(isRestorableUrl(null)).toBe(false);
      expect(isRestorableUrl(undefined)).toBe(false);
      expect(isRestorableUrl(123)).toBe(false);
      expect(isRestorableUrl({})).toBe(false);
    });

    it('should reject invalid URLs', () => {
      expect(isRestorableUrl('not-a-url')).toBe(false);
      expect(isRestorableUrl('://invalid')).toBe(false);
    });

    it('should reject restricted protocols', () => {
      expect(isRestorableUrl('chrome://extensions')).toBe(false);
      expect(isRestorableUrl('chrome-extension://id/page.html')).toBe(false);
      expect(isRestorableUrl('file:///local/path')).toBe(false);
      expect(isRestorableUrl('about:blank')).toBe(false);
      expect(isRestorableUrl('edge://settings')).toBe(false);
      expect(isRestorableUrl('brave://settings')).toBe(false);
    });

    it('should accept only http and https', () => {
      expect(isRestorableUrl('ftp://example.com/file')).toBe(false);
      expect(isRestorableUrl('javascript:alert(1)')).toBe(false);
      expect(isRestorableUrl('data:text/html,<p>x</p>')).toBe(false);
      expect(isRestorableUrl('view-source:https://example.com')).toBe(false);
      expect(isRestorableUrl('moz-extension://id/page.html')).toBe(false);
      expect(isRestorableUrl('blob:https://example.com/uuid')).toBe(false);
    });
  });


  describe('validateTabEntry', () => {
    it('should validate a complete tab entry', () => {
      const tab = {
        url: 'https://example.com',
        creationTime: 1704067200000,
        popTime: 1704153600000,
        title: 'Example', // optional
        favicon: 'https://example.com/favicon.ico' // optional
      };
      const result = validateTabEntry(tab);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject null/undefined', () => {
      expect(validateTabEntry(null).valid).toBe(false);
      expect(validateTabEntry(undefined).valid).toBe(false);
    });

    it('should reject non-object', () => {
      expect(validateTabEntry('string').valid).toBe(false);
      expect(validateTabEntry(123).valid).toBe(false);
    });

    it('should require url, creationTime, popTime', () => {
      const result = validateTabEntry({});
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Missing required field: url');
      expect(result.errors).toContain('Missing required field: creationTime');
      expect(result.errors).toContain('Missing required field: popTime');
    });

    it('should validate field types', () => {
      const result = validateTabEntry({
        url: 123, // should be string
        creationTime: 'string', // should be number
        popTime: 'string' // should be number
      });
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('url is not restorable');
      expect(result.errors).toContain('creationTime must be a number');
      expect(result.errors).toContain('popTime must be a number');
    });
  });

  describe('validateSnoozedTabsV2', () => {
    it('should validate correct V2 structure', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-1', url: 'https://example.com', creationTime: 1704000000000, popTime: 1704067200000 }
        },
        schedule: {
          '1704067200000': ['uuid-1']
        }
      };
      const result = validateSnoozedTabsV2(data);
      expect(result.valid).toBe(true);
    });

    it('should reject an item whose URL is not restorable', () => {
      const data = {
        items: { 'uuid-1': { id: 'uuid-1', url: 'data:text/html,<p>x</p>', creationTime: 1704000000000, popTime: 1704067200000 } },
        schedule: { '1704067200000': ['uuid-1'] }
      };
      expect(validateSnoozedTabsV2(data).valid).toBe(false);
    });

    it('should reject missing items or schedule', () => {
      expect(validateSnoozedTabsV2({ items: {} }).valid).toBe(false);
      expect(validateSnoozedTabsV2({ schedule: {} }).valid).toBe(false);
      expect(validateSnoozedTabsV2(null).valid).toBe(false);
    });

    it('should detect orphaned schedule references', () => {
      const data = {
        items: {},
        schedule: { '1704067200000': ['missing-id'] }
      };
      const result = validateSnoozedTabsV2(data);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('missing item ID'))).toBe(true);
    });

    it('should detect ID mismatch between key and item.id', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-different', url: 'https://example.com', creationTime: 1704000000000, popTime: 1704067200000 }
        },
        schedule: {}
      };
      const result = validateSnoozedTabsV2(data);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('ID Validation Mismatch'))).toBe(true);
    });
  });

  describe('validateSnoozedTabsV2 schedule consistency', () => {
    const POP = 1704067200000;
    const item = (id: string, popTime: number = POP) =>
      ({ id, url: 'https://example.com', creationTime: 1704000000000, popTime });

    it('accepts a canonical store', () => {
      expect(validateSnoozedTabsV2({ items: { a: item('a') }, schedule: { [POP]: ['a'] } }).valid).toBe(true);
    });

    it('rejects values that cannot be stringified without throwing', () => {
      const bad = { id: 'a', url: 'https://example.com', creationTime: 1, popTime: { toString: null } };
      expect(() => validateSnoozedTabsV2({ items: { a: bad }, schedule: { x: ['a'] } })).not.toThrow();
      expect(validateSnoozedTabsV2({ items: { a: bad }, schedule: { x: ['a'] } }).valid).toBe(false);
      const badId = { ...item('a'), id: { toString: null } };
      expect(validateSnoozedTabsV2({ items: { a: badId }, schedule: { [POP]: ['a'] } }).valid).toBe(false);
    });

    it('rejects an own popTime that is undefined, and sanitize drops it', () => {
      const bad = { id: 'a', url: 'https://example.com', creationTime: 1, popTime: undefined };
      expect(validateTabEntry(bad).valid).toBe(false);
      const result = sanitizeSnoozedTabsV2({ items: { a: bad }, schedule: {} });
      expect(result.items).toEqual({});
      expect(validateSnoozedTabsV2(result).valid).toBe(true);
    });

    it('rejects a non-string schedule entry without throwing', () => {
      const data = { items: { a: item('a') }, schedule: { [POP]: ['a', { toString: null }] } };
      expect(() => validateSnoozedTabsV2(data)).not.toThrow();
      expect(validateSnoozedTabsV2(data).valid).toBe(false);
    });

    it('accepts an item whose ID is an Object.prototype name', () => {
      const data = { items: { constructor: item('constructor') }, schedule: { [POP]: ['constructor'] } };
      expect(validateSnoozedTabsV2(data).valid).toBe(true);
    });

    it.each([
      ['an item in no bucket', { items: { a: item('a') }, schedule: {} }],
      ['an item only under a "NaN" key', { items: { a: item('a') }, schedule: { NaN: ['a'] } }],
      ['an item under another time', { items: { a: item('a') }, schedule: { [POP + 1]: ['a'] } }],
      ['the same ID twice', { items: { a: item('a') }, schedule: { [POP]: ['a', 'a'] } }],
      ['popTime NaN', { items: { a: item('a', NaN) }, schedule: { NaN: ['a'] } }],
      ['popTime 1e21', { items: { a: item('a', 1e21) }, schedule: { [String(1e21)]: ['a'] } }],
      ['popTime past the Date range', { items: { a: item('a', 8_640_000_000_000_001) }, schedule: { '8640000000000001': ['a'] } }],
      ['items as an array', { items: [], schedule: {} }],
    ])('rejects %s', (_label, data) => {
      expect(validateSnoozedTabsV2(data).valid).toBe(false);
    });
  });

  describe('sanitizeSnoozedTabsV2 rebuilds the schedule from popTime', () => {
    const POP = 1704067200000;
    const a = { id: 'a', url: 'https://example.com', creationTime: 1704000000000, popTime: POP };

    it.each([
      ['a bucket that is not an array', { [POP]: 'not-array' }],
      ['an item only under a "NaN" key', { NaN: ['a'] }],
      ['an item listed twice', { [POP]: ['a'], [POP + 1]: ['a'] }],
    ])('fixes %s', (_label, schedule) => {
      const result = sanitizeSnoozedTabsV2({ items: { a }, schedule });
      expect(result.schedule).toEqual({ [String(POP)]: ['a'] });
      expect(validateSnoozedTabsV2(result).valid).toBe(true);
    });
  });

  describe('sanitizeSnoozedTabsV2', () => {
    it('keeps only favicons the list can show (https:, chrome-extension:)', () => {
      const base = { url: 'https://example.com', creationTime: 1, popTime: 2 };
      const { items } = sanitizeSnoozedTabsV2({
        version: 2,
        items: {
          a: { ...base, id: 'a', favicon: 'https://example.com/a.ico' },
          b: { ...base, id: 'b', favicon: 'chrome-extension://id/icon.png' },
          c: { ...base, id: 'c', favicon: 'data:image/png;base64,AAAA' },
          d: { ...base, id: 'd', favicon: 'http://example.com/d.ico' },
        },
        schedule: { 2: ['a', 'b', 'c', 'd'] },
      });
      expect(items.a.favicon).toBe('https://example.com/a.ico');
      expect(items.b.favicon).toBe('chrome-extension://id/icon.png');
      expect(items.c.favicon).toBeUndefined();
      expect(items.d.favicon).toBeUndefined();
    });

    it('should return empty structure for null/undefined', () => {
      expect(sanitizeSnoozedTabsV2(null)).toEqual({ items: {}, schedule: {} });
      expect(sanitizeSnoozedTabsV2(undefined)).toEqual({ items: {}, schedule: {} });
    });

    it('should return empty structure for non-object', () => {
      expect(sanitizeSnoozedTabsV2('string')).toEqual({ items: {}, schedule: {} });
    });

    it('should remove invalid items', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-1', url: 'https://valid.com', creationTime: 1704000000000, popTime: 1704067200000 },
          'uuid-2': { invalid: 'entry' } // missing required fields
        },
        schedule: {
          '1704067200000': ['uuid-1', 'uuid-2']
        }
      };
      const sanitized = sanitizeSnoozedTabsV2(data);
      expect(Object.keys(sanitized.items)).toHaveLength(1);
      expect(sanitized.items['uuid-1']).toBeDefined();
      expect(sanitized.items['uuid-2']).toBeUndefined();
    });

    it('should remove orphaned schedule entries', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-1', url: 'https://valid.com', creationTime: 1704000000000, popTime: 1704067200000 }
        },
        schedule: {
          '1704067200000': ['uuid-1', 'uuid-missing'],
          '1704153600000': ['uuid-gone'] // all IDs missing
        }
      };
      const sanitized = sanitizeSnoozedTabsV2(data);
      expect(sanitized.schedule['1704067200000']).toEqual(['uuid-1']);
      expect(sanitized.schedule['1704153600000']).toBeUndefined();
    });

    it('should remove items with ID mismatch', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-wrong', url: 'https://valid.com', creationTime: 1704000000000, popTime: 1704067200000 }
        },
        schedule: { '1704067200000': ['uuid-1'] }
      };
      const sanitized = sanitizeSnoozedTabsV2(data);
      expect(Object.keys(sanitized.items)).toHaveLength(0);
      expect(sanitized.schedule['1704067200000']).toBeUndefined();
    });

    it('should remove items with non-restorable URLs (chrome://, etc.)', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-1', url: 'chrome://extensions', creationTime: 1704000000000, popTime: 1704067200000 },
          'uuid-2': { id: 'uuid-2', url: 'chrome-extension://abc123/page.html', creationTime: 1704000000000, popTime: 1704067200000 },
          'uuid-3': { id: 'uuid-3', url: 'https://valid.com', creationTime: 1704000000000, popTime: 1704067200000 }
        },
        schedule: {
          '1704067200000': ['uuid-1', 'uuid-2', 'uuid-3']
        }
      };
      const sanitized = sanitizeSnoozedTabsV2(data);
      expect(Object.keys(sanitized.items)).toHaveLength(1);
      expect(sanitized.items['uuid-1']).toBeUndefined();
      expect(sanitized.items['uuid-2']).toBeUndefined();
      expect(sanitized.items['uuid-3']).toBeDefined();
      expect(sanitized.schedule['1704067200000']).toEqual(['uuid-3']);
    });

    it('should remove items with other restricted protocols', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-1', url: 'file:///local/path', creationTime: 1704000000000, popTime: 1704067200000 },
          'uuid-2': { id: 'uuid-2', url: 'about:blank', creationTime: 1704000000000, popTime: 1704067200000 },
          'uuid-3': { id: 'uuid-3', url: 'edge://settings', creationTime: 1704000000000, popTime: 1704067200000 },
          'uuid-4': { id: 'uuid-4', url: 'brave://settings', creationTime: 1704000000000, popTime: 1704067200000 }
        },
        schedule: {
          '1704067200000': ['uuid-1', 'uuid-2', 'uuid-3', 'uuid-4']
        }
      };
      const sanitized = sanitizeSnoozedTabsV2(data);
      expect(Object.keys(sanitized.items)).toHaveLength(0);
      expect(sanitized.schedule['1704067200000']).toBeUndefined();
    });

    it('should preserve valid items and schedule', () => {
      const data = {
        items: {
          'uuid-1': { id: 'uuid-1', url: 'https://example.com', creationTime: 1704000000000, popTime: 1704067200000, title: 'Test' }
        },
        schedule: {
          '1704067200000': ['uuid-1']
        }
      };
      const sanitized = sanitizeSnoozedTabsV2(data);
      expect(sanitized.items['uuid-1'].title).toBe('Test');
      expect(sanitized.schedule['1704067200000']).toEqual(['uuid-1']);
    });
  });
});

describe('repeat', () => {
  const base = { id: 'a', url: 'https://example.com', creationTime: 1, popTime: 1704067200000 };
  const store = (item: Record<string, unknown>) => ({ items: { a: item }, schedule: { '1704067200000': ['a'] } });

  it('isValidRepeat accepts a weekly rule', () => {
    expect(isValidRepeat({ days: [1, 2, 3, 4, 5], minute: 540 })).toBe(true);
    expect(isValidRepeat({ days: [0, 1, 2, 3, 4, 5, 6], minute: 0 })).toBe(true);
    expect(isValidRepeat({ days: [6], minute: 1439 })).toBe(true);
  });

  it.each([
    ['empty days', { days: [], minute: 540 }],
    ['unsorted days', { days: [2, 1], minute: 540 }],
    ['duplicate days', { days: [1, 1], minute: 540 }],
    ['day 7', { days: [7], minute: 540 }],
    ['a negative day', { days: [-1], minute: 540 }],
    ['a non-integer day', { days: [1.5], minute: 540 }],
    ['a string day', { days: ['1'], minute: 540 }],
    ['minute 1440', { days: [1], minute: 1440 }],
    ['a non-integer minute', { days: [1], minute: 1.5 }],
    ['missing days', { minute: 540 }],
    ['missing minute', { days: [1] }],
    ['an array', [1, 540]],
    ['null', null],
    ['a string', 'daily'],
  ])('isValidRepeat rejects %s', (_label, value) => {
    expect(isValidRepeat(value)).toBe(false);
  });

  it('validateSnoozedTabsV2 checks repeat per item', () => {
    expect(validateSnoozedTabsV2(store({ ...base, repeat: { days: [], minute: 0 } })).valid).toBe(false);
    expect(validateSnoozedTabsV2(store({ ...base, repeat: { days: [1], minute: 540 } })).valid).toBe(true);
    expect(validateSnoozedTabsV2(store(base)).valid).toBe(true);
  });

  it('validateTabEntry ignores repeat', () => {
    expect(validateTabEntry({ ...base, repeat: { days: [], minute: 0 } }).valid).toBe(true);
  });

  it('normalizeItem keeps a valid repeat as a fresh copy', () => {
    const repeat = { days: [1, 3], minute: 540 };
    const item = normalizeItem({ ...base, repeat });
    expect(item?.repeat).toEqual(repeat);
    expect(item?.repeat).not.toBe(repeat);
    expect(item?.repeat?.days).not.toBe(repeat.days);
  });

  it('normalizeItem keeps an item whose only fault is a malformed repeat, without it', () => {
    const item = normalizeItem({ ...base, repeat: { days: [9], minute: 0 } });
    expect(item).toEqual(base);
    expect(item).not.toHaveProperty('repeat');
  });

  it('sanitizeSnoozedTabsV2 keeps an item with a malformed repeat', () => {
    const { items, schedule } = sanitizeSnoozedTabsV2(store({ ...base, repeat: 'daily' }));
    expect(items.a).toEqual(base);
    expect(schedule).toEqual({ '1704067200000': ['a'] });
  });
});
