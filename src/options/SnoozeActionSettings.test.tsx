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
    render(<SnoozeActionSettings resetting={false} settings={settings} updateSetting={updateSetting} resetShortcuts={vi.fn()} restoreShortcuts={vi.fn()} />);

    expect(screen.getByText('Snooze Actions')).toBeInTheDocument();
    expect(screen.getByText('Reset default')).toBeInTheDocument();
  });

  it('renders ShortcutEditor child', () => {
    const settings = { shortcuts: {} };
    const updateSetting = vi.fn().mockResolvedValue({ previous: undefined });
    render(<SnoozeActionSettings resetting={false} settings={settings} updateSetting={updateSetting} resetShortcuts={vi.fn()} restoreShortcuts={vi.fn()} />);

    expect(screen.getByTestId('shortcut-editor')).toBeInTheDocument();
  });

  it('resets, then offers Undo that restores with the reset token', async () => {
    const resetShortcuts = vi.fn().mockResolvedValue({ token: 'tok' });
    const restoreShortcuts = vi.fn();
    render(<SnoozeActionSettings resetting={false} settings={{ shortcuts: { tomorrow: ['custom'] } }} updateSetting={vi.fn()} resetShortcuts={resetShortcuts} restoreShortcuts={restoreShortcuts} />);

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(
      'Shortcuts reset to default',
      { action: { label: 'Undo', onClick: expect.any(Function) } }
    ));
    const { action } = vi.mocked(toast).mock.calls[0][1] as unknown as { action: { onClick: () => void } };
    action.onClick();

    expect(restoreShortcuts).toHaveBeenCalledWith('tok');
  });

  it('says it reset without an Undo when there was nothing stored to restore', async () => {
    render(<SnoozeActionSettings resetting={false} settings={{}} updateSetting={vi.fn()} resetShortcuts={vi.fn().mockResolvedValue({ token: null })} restoreShortcuts={vi.fn()} />);

    fireEvent.click(screen.getByText('Reset default'));

    await waitFor(() => expect(toast).toHaveBeenCalledWith('Shortcuts reset to default', undefined));
  });

  it('disables Reset while a reset is in flight', () => {
    render(<SnoozeActionSettings resetting settings={{}} updateSetting={vi.fn()} resetShortcuts={vi.fn()} restoreShortcuts={vi.fn()} />);

    expect(screen.getByRole('button', { name: /Reset default/ })).toBeDisabled();
  });

  it('offers no Undo when the reset could not be saved', async () => {
    const resetShortcuts = vi.fn().mockResolvedValue(null);
    render(<SnoozeActionSettings resetting={false} settings={{ shortcuts: {} }} updateSetting={vi.fn()} resetShortcuts={resetShortcuts} restoreShortcuts={vi.fn()} />);

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(resetShortcuts).toHaveBeenCalled());

    expect(toast).not.toHaveBeenCalled();
  });

  it('correctly passes updates from ShortcutEditor', () => {
      const settings = { shortcuts: {} };
      const updateSetting = vi.fn().mockResolvedValue({ previous: undefined });
      render(<SnoozeActionSettings resetting={false} settings={settings} updateSetting={updateSetting} resetShortcuts={vi.fn()} restoreShortcuts={vi.fn()} />);

      // Trigger the mock button inside ShortcutEditor
      fireEvent.click(screen.getByText('Modify Shortcut'));

      expect(updateSetting).toHaveBeenCalledWith('shortcuts', expect.objectContaining({ 'test': ['modified'] }));
  });
});
