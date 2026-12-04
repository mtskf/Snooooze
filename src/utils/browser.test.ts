import { describe, expect, it } from 'vitest';
import { extensionShortcutsUrl, storeReviewLink } from './browser';

const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE_UA = `${CHROME_UA} Edg/131.0.0.0`;

describe('extensionShortcutsUrl', () => {
  it('opens the Chrome shortcuts page in Chrome', () => {
    expect(extensionShortcutsUrl(CHROME_UA)).toBe('chrome://extensions/shortcuts');
  });

  it('opens the Edge shortcuts page in Edge', () => {
    expect(extensionShortcutsUrl(EDGE_UA)).toBe('edge://extensions/shortcuts');
  });
});

describe('storeReviewLink', () => {
  it('links to the Chrome Web Store reviews in Chrome', () => {
    expect(storeReviewLink(CHROME_UA)).toEqual({
      url: 'https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk/reviews',
      storeName: 'Chrome Web Store',
    });
  });

  it('has no link in Edge until the Edge listing exists', () => {
    expect(storeReviewLink(EDGE_UA)).toBeNull();
  });
});
