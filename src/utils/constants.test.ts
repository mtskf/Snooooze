import { describe, it, expect } from 'vitest';
import { NOTIFICATION_ICON_URL, OPTIONS_PAGE_PATH } from './constants';
import manifest from '../../public/manifest.json';

// public/ is copied to the dist/ root as-is, so extension-relative paths map 1:1
const publicAssets = Object.keys(import.meta.glob('/public/**/*.png'));

describe('NOTIFICATION_ICON_URL', () => {
  it('points to an asset shipped in the build', () => {
    expect(publicAssets).toContain(`/public/${NOTIFICATION_ICON_URL}`);
  });
});

describe('OPTIONS_PAGE_PATH', () => {
  it('matches the options page declared in the Chrome manifest', () => {
    expect(OPTIONS_PAGE_PATH).toBe(manifest.options_page);
  });
});
