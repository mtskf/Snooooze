import { describe, expect, it } from 'vitest';
import manifest from '../public/manifest.json';

// The Chrome Web Store uses the manifest name as the listing title and the
// description as the summary, per locale (ADR-032). The limits are the store's;
// requiring the same keys in every locale stops a listing field from silently
// falling back to English when a translation is missing.
type Messages = Record<string, { message: string }>;
const files = import.meta.glob<Messages>('../public/_locales/*/messages.json', { eager: true, import: 'default' });
const byLocale = Object.fromEntries(
  Object.entries(files).map(([path, messages]) => [path.split('/').at(-2) as string, messages]),
);
const locales = Object.keys(byLocale);

describe('manifest name and description', () => {
  it('come from the default locale messages', () => {
    expect(manifest.name).toBe('__MSG_extName__');
    expect(manifest.description).toBe('__MSG_extDescription__');
    // English is the fallback; Japanese has its own store listing (ADR-032).
    expect(manifest.default_locale).toBe('en');
    expect(locales).toEqual(expect.arrayContaining(['en', 'ja']));
  });

  it.each(locales)('fit the store limits in %s', (locale: string) => {
    const messages = byLocale[locale];
    expect(Object.keys(messages).sort()).toEqual(Object.keys(byLocale[manifest.default_locale]).sort());
    expect([...messages.extName.message].length).toBeLessThanOrEqual(75);
    expect([...messages.extDescription.message].length).toBeLessThanOrEqual(132);
    // Edge Add-ons shows the same strings and rejects a listing that names Chrome (ADR-033).
    expect(`${messages.extName.message} ${messages.extDescription.message}`).not.toMatch(/chrome/i);
  });
});
