import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import GlobalShortcutSettings from './GlobalShortcutSettings';

declare const global: typeof globalThis & {
  chrome: typeof chrome;
};

describe('GlobalShortcutSettings', () => {
  beforeEach(() => {
    global.chrome = {
      tabs: {
        create: vi.fn().mockResolvedValue({})
      }
    } as unknown as typeof chrome;
  });

  it('renders the current shortcut', () => {
    render(<GlobalShortcutSettings extensionShortcut="Alt+S" />);
    expect(screen.getByText('Alt+S')).toBeInTheDocument();
  });

  it('renders "Not set" if no shortcut provided', () => {
    render(<GlobalShortcutSettings extensionShortcut={null} />);
    expect(screen.getByText('Not set')).toBeInTheDocument();
  });

  it('opens the Chrome extension shortcuts page on click', () => {
    render(<GlobalShortcutSettings extensionShortcut="Alt+S" />);

    fireEvent.click(screen.getByRole('button'));

    expect(global.chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome://extensions/shortcuts' });
  });
});
