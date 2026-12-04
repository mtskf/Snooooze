import { describe, expect, it } from 'vitest';
import { extensionShortcutsUrl } from './browser';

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
