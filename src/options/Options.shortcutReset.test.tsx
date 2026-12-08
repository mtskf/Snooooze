import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toast } from 'sonner';
import { DEFAULT_SHORTCUTS } from '@/utils/constants';

const sendMessage = vi.hoisted(() => vi.fn());
vi.mock('@/messages', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/messages')>()),
  sendMessage,
}));
vi.mock('./TimeSettings', () => ({ default: () => null }));
vi.mock('./GlobalShortcutSettings', () => ({ default: () => null }));
vi.mock('./AppearanceSettings', () => ({ default: () => null }));
vi.mock('./ShortcutEditor', () => ({
  default: ({ shortcuts }: { shortcuts: Record<string, string[]> }) => (
    <output aria-label="tomorrow keys">{shortcuts.tomorrow.join(',')}</output>
  ),
}));

import Options from './Options';

describe('Options shortcut reset', () => {
  beforeEach(() => {
    act(() => { toast.dismiss(); });
    window.history.replaceState(null, '', '#settings');
    vi.clearAllMocks();
    vi.stubGlobal('chrome', {
      storage: {
        local: { get: vi.fn().mockResolvedValue({}) },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      commands: { getAll: vi.fn().mockResolvedValue([]) },
    });
  });

  it('sends Undo as restoreShortcuts with the stored field and the reset map, and reports a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const restores: unknown[] = [];
    sendMessage.mockImplementation(async (action: string, payload?: Record<string, unknown>) => {
      if (action === 'getSettings') return { shortcuts: { tomorrow: ['X'] } };
      if (action === 'setSettings') return { success: true, previous: { shortcuts: { tomorrow: ['X'] } } };
      if (action === 'restoreShortcuts') {
        restores.push(payload);
        throw new Error('Shortcuts changed since the reset');
      }
      return undefined;
    });
    render(<Options />);
    const keys = await screen.findByLabelText('tomorrow keys');
    await waitFor(() => expect(keys).toHaveTextContent('X'));

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(',')));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByText("Couldn't undo the reset")).toBeInTheDocument();
    expect(restores).toEqual([{ previous: { tomorrow: ['X'] }, expected: DEFAULT_SHORTCUTS }]);
    // Not optimistic: nothing was written, so the defaults stay
    expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(','));
  });

  it('puts the old shortcuts back and offers no Undo when the reset itself fails to save', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let rejectReset: (error: Error) => void = () => {};
    sendMessage.mockImplementation((action: string) => {
      if (action === 'getSettings') return Promise.resolve({ shortcuts: { tomorrow: ['X'] } });
      if (action === 'setSettings') return new Promise((_resolve, reject) => { rejectReset = reject; });
      return Promise.resolve(undefined);
    });
    render(<Options />);
    const keys = await screen.findByLabelText('tomorrow keys');
    await waitFor(() => expect(keys).toHaveTextContent('X'));

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(',')));
    expect(screen.queryByText('Shortcuts reset to default')).not.toBeInTheDocument();
    await act(async () => { rejectReset(new Error('quota')); });

    expect(await screen.findByText("Couldn't save setting")).toBeInTheDocument();
    expect(keys).toHaveTextContent('X');
    expect(screen.queryByText('Shortcuts reset to default')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('undoes a reset with the stored field even when the initial read fell back to defaults', async () => {
    // GET_SETTINGS answers defaults when storage fails to read; the write's own read saw the real value
    const restores: unknown[] = [];
    sendMessage.mockImplementation(async (action: string, payload?: Record<string, unknown>) => {
      if (action === 'getSettings') return {};
      if (action === 'setSettings') return { success: true, previous: { shortcuts: { tomorrow: ['Y'] } } };
      if (action === 'restoreShortcuts') restores.push(payload);
      return undefined;
    });
    render(<Options />);
    await screen.findByLabelText('tomorrow keys');

    fireEvent.click(screen.getByText('Reset default'));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(restores).toHaveLength(1));
    expect(restores[0]).toEqual({ previous: { tomorrow: ['Y'] }, expected: DEFAULT_SHORTCUTS });
  });
});
