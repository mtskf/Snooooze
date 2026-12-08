import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SnoozeActionSettings from './SnoozeActionSettings';
import { DEFAULT_SHORTCUTS } from '@/utils/constants';
import { toast } from 'sonner';

vi.mock('sonner', () => ({ toast: vi.fn() }));

// Mock ShortcutEditor since it's a complex child component
vi.mock('./ShortcutEditor', () => ({
  default: ({ shortcuts, onUpdate }: { shortcuts: Record<string, string[]>; onUpdate: (shortcuts: Record<string, string[]>) => void }) => (
    <div data-testid="shortcut-editor">
      ShortcutEditor Mock
      <button onClick={() => onUpdate({ ...shortcuts, 'test': ['modified'] })}>
        Modify Shortcut
      </button>
    </div>
  )
}));

describe('SnoozeActionSettings', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders header and reset button', () => {
    const settings = { shortcuts: {} };
    const updateSetting = vi.fn().mockResolvedValue({ previous: undefined });
    render(<SnoozeActionSettings settings={settings} updateSetting={updateSetting} restoreShortcuts={vi.fn()} />);

    expect(screen.getByText('Snooze Actions')).toBeInTheDocument();
    expect(screen.getByText('Reset default')).toBeInTheDocument();
  });

  it('renders ShortcutEditor child', () => {
    const settings = { shortcuts: {} };
    const updateSetting = vi.fn().mockResolvedValue({ previous: undefined });
    render(<SnoozeActionSettings settings={settings} updateSetting={updateSetting} restoreShortcuts={vi.fn()} />);

    expect(screen.getByTestId('shortcut-editor')).toBeInTheDocument();
  });

  it('resets to defaults at once and offers Undo that restores the stored field if still unchanged', async () => {
    const settings = { shortcuts: { 'tomorrow': ['custom'] } };
    // Storage held a map that differs from what is shown, so Undo must use the stored one
    const updateSetting = vi.fn().mockResolvedValue({ previous: { tomorrow: ['stored'] } });
    const restoreShortcuts = vi.fn();
    render(<SnoozeActionSettings settings={settings} updateSetting={updateSetting} restoreShortcuts={restoreShortcuts} />);

    fireEvent.click(screen.getByText('Reset default'));

    expect(updateSetting).toHaveBeenCalledTimes(1);
    expect(updateSetting).toHaveBeenCalledWith('shortcuts', DEFAULT_SHORTCUTS);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(
      'Shortcuts reset to default',
      { action: { label: 'Undo', onClick: expect.any(Function) } }
    ));

    const { action } = vi.mocked(toast).mock.calls[0][1] as unknown as { action: { onClick: () => void } };
    action.onClick();

    // The reset wrote the defaults, so that is what the stored shortcuts must still be
    expect(restoreShortcuts).toHaveBeenCalledWith({ tomorrow: ['stored'] }, DEFAULT_SHORTCUTS);
  });

  it('asks to remove the field when storage held no shortcuts', async () => {
    const updateSetting = vi.fn().mockResolvedValue({ previous: undefined });
    const restoreShortcuts = vi.fn();
    render(<SnoozeActionSettings settings={{}} updateSetting={updateSetting} restoreShortcuts={restoreShortcuts} />);

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const { action } = vi.mocked(toast).mock.calls[0][1] as unknown as { action: { onClick: () => void } };
    action.onClick();

    expect(restoreShortcuts).toHaveBeenCalledWith(undefined, DEFAULT_SHORTCUTS);
  });

  it('offers no Undo when the reset could not be saved', async () => {
    const updateSetting = vi.fn().mockResolvedValue(null);
    render(<SnoozeActionSettings settings={{ shortcuts: {} }} updateSetting={updateSetting} restoreShortcuts={vi.fn()} />);

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(updateSetting).toHaveBeenCalled());

    expect(toast).not.toHaveBeenCalled();
  });

  it('correctly passes updates from ShortcutEditor', () => {
      const settings = { shortcuts: {} };
      const updateSetting = vi.fn().mockResolvedValue({ previous: undefined });
      render(<SnoozeActionSettings settings={settings} updateSetting={updateSetting} restoreShortcuts={vi.fn()} />);

      // Trigger the mock button inside ShortcutEditor
      fireEvent.click(screen.getByText('Modify Shortcut'));

      expect(updateSetting).toHaveBeenCalledWith('shortcuts', expect.objectContaining({ 'test': ['modified'] }));
  });
});
