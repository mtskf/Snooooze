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
});
