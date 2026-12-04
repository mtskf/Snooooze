import { describe, it, expect } from 'vitest';
import { getColorScheme, type Appearance } from './snoozeOptions';

describe('getColorScheme', () => {
  it('resolves each appearance to its own palette', () => {
    expect(getColorScheme('vivid')).not.toBe(getColorScheme('default'));
    expect(getColorScheme('heatmap')).not.toBe(getColorScheme('vivid'));
    expect(getColorScheme(undefined)).toBe(getColorScheme('default'));
  });

  // Appearance is read from storage without validation
  it.each(['constructor', 'toString', 'neon'])('falls back to the default palette for %s', (stored) => {
    expect(getColorScheme(stored as Appearance)).toBe(getColorScheme('default'));
  });
});
