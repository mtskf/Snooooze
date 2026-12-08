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

  it('shows the defaults at once, undoes with the reset token, and reports a refused Undo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const restores: unknown[] = [];
    sendMessage.mockImplementation(async (action: string, payload?: Record<string, unknown>) => {
      if (action === 'getSettings') return { shortcuts: { tomorrow: ['X'] } };
      if (action === 'resetShortcuts') return { success: true, token: 'tok' };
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
    expect(restores).toEqual([{ token: 'tok' }]);
    // Not optimistic: the refused Undo wrote nothing, so the defaults stay
    expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(','));
  });

  it('puts the old shortcuts back and offers no Undo when the reset itself fails to save', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let rejectReset: (error: Error) => void = () => {};
    sendMessage.mockImplementation((action: string) => {
      if (action === 'getSettings') return Promise.resolve({ shortcuts: { tomorrow: ['X'] } });
      if (action === 'resetShortcuts') return new Promise((_resolve, reject) => { rejectReset = reject; });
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

  it('sends one reset for two quick clicks and ends on the stored shortcut when it fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let rejectReset: (error: Error) => void = () => {};
    let resets = 0;
    sendMessage.mockImplementation((action: string) => {
      if (action === 'getSettings') return Promise.resolve({ shortcuts: { tomorrow: ['Y'] } });
      if (action === 'resetShortcuts') {
        resets++;
        return new Promise((_resolve, reject) => { rejectReset = reject; });
      }
      return Promise.resolve(undefined);
    });
    render(<Options />);
    const keys = await screen.findByLabelText('tomorrow keys');
    await waitFor(() => expect(keys).toHaveTextContent('Y'));

    const reset = screen.getByRole('button', { name: /Reset default/ });
    fireEvent.click(reset);
    fireEvent.click(reset);
    await act(async () => { rejectReset(new Error('quota')); });

    await waitFor(() => expect(keys).toHaveTextContent('Y'));
    expect(resets).toBe(1);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('keeps Reset disabled across a tab switch while the reset is in flight', async () => {
    let resets = 0;
    sendMessage.mockImplementation((action: string) => {
      if (action === 'getSettings') return Promise.resolve({ shortcuts: { tomorrow: ['Y'] } });
      if (action === 'resetShortcuts') {
        resets++;
        return new Promise(() => {});
      }
      return Promise.resolve(undefined);
    });
    render(<Options />);
    await screen.findByLabelText('tomorrow keys');
    fireEvent.click(screen.getByText('Reset default'));

    // Away to the Snoozed tab, which unmounts the settings panel, and back
    const switchTo = (hash: string) => act(() => {
      window.history.replaceState(null, '', hash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await switchTo('#snoozed-tabs');
    await switchTo('#settings');

    expect(await screen.findByRole('button', { name: /Reset default/ })).toBeDisabled();
    expect(resets).toBe(1);
  });

  it('keeps a newer value from storage when the reset fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let rejectReset: (error: Error) => void = () => {};
    sendMessage.mockImplementation((action: string) => {
      if (action === 'getSettings') return Promise.resolve({ shortcuts: { tomorrow: ['Y'] } });
      if (action === 'resetShortcuts') return new Promise((_resolve, reject) => { rejectReset = reject; });
      return Promise.resolve(undefined);
    });
    render(<Options />);
    const keys = await screen.findByLabelText('tomorrow keys');
    await waitFor(() => expect(keys).toHaveTextContent('Y'));

    fireEvent.click(screen.getByText('Reset default'));
    await waitFor(() => expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(',')));
    // Another Options page saved X meanwhile
    act(() => {
      for (const [listener] of vi.mocked(chrome.storage.onChanged.addListener).mock.calls) {
        (listener as (changes: unknown, area: string) => void)({ settings: { newValue: { shortcuts: { tomorrow: ['X'] } } } }, 'local');
      }
    });
    await act(async () => { rejectReset(new Error('quota')); });

    expect(await screen.findByText("Couldn't save setting")).toBeInTheDocument();
    expect(keys).toHaveTextContent('X');
  });

  it('keeps the defaults when another page reset first and this reset then fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let rejectReset: (error: Error) => void = () => {};
    sendMessage.mockImplementation((action: string) => {
      if (action === 'getSettings') return Promise.resolve({ shortcuts: { tomorrow: ['Y'] } });
      if (action === 'resetShortcuts') return new Promise((_resolve, reject) => { rejectReset = reject; });
      return Promise.resolve(undefined);
    });
    render(<Options />);
    const keys = await screen.findByLabelText('tomorrow keys');
    await waitFor(() => expect(keys).toHaveTextContent('Y'));

    fireEvent.click(screen.getByText('Reset default'));
    // Another page's reset reaches storage first: the field is absent there
    act(() => {
      for (const [listener] of vi.mocked(chrome.storage.onChanged.addListener).mock.calls) {
        (listener as (changes: unknown, area: string) => void)({ settings: { newValue: {} } }, 'local');
      }
    });
    await act(async () => { rejectReset(new Error('quota')); });

    expect(await screen.findByText("Couldn't save setting")).toBeInTheDocument();
    expect(keys).toHaveTextContent(DEFAULT_SHORTCUTS.tomorrow.join(','));
  });
});
