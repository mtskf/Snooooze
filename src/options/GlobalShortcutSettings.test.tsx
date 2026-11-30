import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import GlobalShortcutSettings from './GlobalShortcutSettings';
import { tabs } from '@/utils/ChromeApi';

vi.mock('@/utils/ChromeApi', () => ({
  tabs: {
    create: vi.fn(),
  },
}));

describe('GlobalShortcutSettings', () => {
  beforeEach(() => {
    vi.mocked(tabs.create).mockReset().mockResolvedValue({} as chrome.tabs.Tab);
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

    expect(tabs.create).toHaveBeenCalledWith({ url: 'chrome://extensions/shortcuts' });
  });
});
