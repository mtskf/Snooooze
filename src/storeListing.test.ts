import { describe, expect, it } from 'vitest';
import descriptionEn from '../docs/STORE_DESCRIPTION.txt?raw';
import descriptionJa from '../docs/STORE_DESCRIPTION.ja.txt?raw';
import searchTermsEn from '../docs/STORE_SEARCH_TERMS.txt?raw';
import searchTermsJa from '../docs/STORE_SEARCH_TERMS.ja.txt?raw';
import privacyPolicy from '../docs/privacy.html?raw';

// One listing text per language serves both the Chrome Web Store and Edge
// Add-ons (ADR-033). Edge certification rejects a description that names
// Chrome, and the limits below are Edge's; the Chrome Web Store's are looser.
describe.each([
  ['en', descriptionEn, searchTermsEn],
  ['ja', descriptionJa, searchTermsJa],
])('store listing (%s)', (_locale, description, searchTerms) => {
  it('has a browser-neutral description within the Edge length limits', () => {
    expect(description).not.toMatch(/chrome/i);
    expect([...description].length).toBeGreaterThanOrEqual(250);
    expect([...description].length).toBeLessThanOrEqual(10000);
  });

  it('has Edge search terms within the limits', () => {
    const terms = searchTerms.split('\n').map((term) => term.trim()).filter(Boolean);
    expect(terms.length).toBeGreaterThan(0);
    expect(terms.length).toBeLessThanOrEqual(7);
    for (const term of terms) expect([...term].length).toBeLessThanOrEqual(30);
    expect(terms.join(' ').split(/\s+/).length).toBeLessThanOrEqual(21);
  });
});

// Both stores link to the same privacy policy, so it names no browser either.
// The chrome.storage API names stay: Edge implements the same API.
it('privacy policy is browser-neutral', () => {
  expect(privacyPolicy.replace(/chrome\.storage/g, '')).not.toMatch(/\b(chrome|edge)\b/i);
});
