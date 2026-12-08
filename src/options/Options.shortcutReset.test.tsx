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

  it('keeps the defaults on screen when the Undo save fails, since they are what is stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let saves = 0;
    sendMessage.mockImplementation(async (action: string) => {
      if (action === 'getSettings') return { shortcuts: { tomorrow: ['X'] } };
      if (action === 'setSettings' && ++saves === 2) throw new Error('quota');
      return undefined;
    });
    render(<Options />);
    const keys = await screen.findByLabelText('tomorrow keys');
    await waitFor(() => expect(keys).toHaveTextContent('X'));

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(',')));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByText("Couldn't save setting")).toBeInTheDocument();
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

  it.each([
    ['pending', () => new Promise(() => {})],
    ['failed', () => Promise.reject(new Error('no worker'))],
  ])('keeps Reset disabled while the settings read is %s', async (_name, read) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMessage.mockImplementation((action: string) => (action === 'getSettings' ? read() : Promise.resolve(undefined)));
    render(<Options />);
    await screen.findByLabelText('tomorrow keys');

    expect(screen.getByRole('button', { name: /Reset default/ })).toBeDisabled();
  });

  it('undoes a reset back to the stored custom shortcut once settings are loaded', async () => {
    sendMessage.mockImplementation(async (action: string) =>
      action === 'getSettings' ? { shortcuts: { tomorrow: ['Y'] } } : undefined
    );
    render(<Options />);
    const keys = await screen.findByLabelText('tomorrow keys');
    await waitFor(() => expect(screen.getByRole('button', { name: /Reset default/ })).toBeEnabled());

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(',')));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(keys).toHaveTextContent('Y'));
  });
});
