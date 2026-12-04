import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import ReviewPrompt from './ReviewPrompt';

const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REVIEWS_URL = 'https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk/reviews';

type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;

let stored: Record<string, unknown>;
let listeners: Set<Listener>;

// Writes notify listeners like chrome.storage does, so other Options tabs can be simulated
const writeStorage = async (items: Record<string, unknown>) => {
  const changes = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { oldValue: stored[k], newValue: v }]));
  Object.assign(stored, items);
  listeners.forEach((l) => l(changes, 'local'));
};

beforeEach(() => {
  stored = {};
  listeners = new Set();
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
        set: vi.fn(writeStorage),
      },
      onChanged: {
        addListener: (l: Listener) => listeners.add(l),
        removeListener: (l: Listener) => listeners.delete(l),
      },
    },
  });
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_UA);
});

afterEach(() => {
  // Unmount first: removing the storage listener needs the stubbed chrome
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Lets the storage read settle, so a prompt that is not shown is really absent
const renderPrompt = async (returnFocus = vi.fn()) => {
  await act(async () => {
    render(<ReviewPrompt returnFocus={returnFocus} />);
  });
  return returnFocus;
};

const rateLink = () => screen.queryByRole('link', { name: /rate on the chrome web store/i });
const dismissButton = () => screen.getByRole('button', { name: /dismiss rating request/i });

describe('ReviewPrompt', () => {
  it('is not shown at 9 snoozes', async () => {
    stored.reviewPrompt = 9;
    await renderPrompt();
    expect(rateLink()).not.toBeInTheDocument();
  });

  it('is shown at 10 snoozes as a group named by its title, linking to the store reviews in a new tab', async () => {
    stored.reviewPrompt = 10;
    await renderPrompt();
    // A group, not Alert's role="alert", so a screen reader is not interrupted
    expect(screen.getByRole('group', { name: "How's Snooooze working for you?" })).toBeInTheDocument();
    const link = rateLink();
    expect(link).toHaveAttribute('href', REVIEWS_URL);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('appears on a page already open when the 10th snooze is counted', async () => {
    stored.reviewPrompt = 9;
    await renderPrompt();
    await act(() => writeStorage({ reviewPrompt: 10 }));
    expect(rateLink()).toBeInTheDocument();
  });

  it('goes away when another Options tab dismisses it', async () => {
    stored.reviewPrompt = 10;
    await renderPrompt();
    await act(() => writeStorage({ reviewPrompt: 'done' }));
    expect(rateLink()).not.toBeInTheDocument();
  });

  it('keeps a change that arrives before the first read returns', async () => {
    stored.reviewPrompt = 10;
    let finishRead: () => void = () => {};
    vi.mocked(chrome.storage.local.get).mockImplementationOnce(
      (key) => new Promise((resolve) => { finishRead = () => resolve({ [key as string]: 10 }); }),
    );
    await renderPrompt();
    await act(() => writeStorage({ reviewPrompt: 'done' }));
    await act(async () => finishRead());
    expect(rateLink()).not.toBeInTheDocument();
  });

  it('drops a stale first read when StrictMode replays the effect', async () => {
    stored.reviewPrompt = 10;
    const reads: Array<() => void> = [];
    vi.mocked(chrome.storage.local.get).mockImplementation(
      (key) => new Promise((resolve) => { reads.push(() => resolve({ [key as string]: 10 })); }),
    );
    await act(async () => {
      render(<StrictMode><ReviewPrompt returnFocus={vi.fn()} /></StrictMode>);
    });
    expect(reads).toHaveLength(2);
    // The live listener sees 'done'; the first setup's read, made before it, comes back last
    await act(() => writeStorage({ reviewPrompt: 'done' }));
    await act(async () => { reads[1](); reads[0](); });
    expect(rateLink()).not.toBeInTheDocument();
  });

  it.each([
    ['following the link', () => fireEvent.click(rateLink()!)],
    ['middle-clicking the link', () => fireEvent(rateLink()!, new MouseEvent('auxclick', { bubbles: true, button: 1 }))],
    ['closing it', () => fireEvent.click(dismissButton())],
  ])('is gone for good after %s', async (_, use) => {
    stored.reviewPrompt = 10;
    await renderPrompt();
    await act(async () => use());
    expect(rateLink()).not.toBeInTheDocument();
    expect(stored.reviewPrompt).toBe('done');
  });

  // Covers this page's own dismissal and one made in another Options tab
  it.each([
    ['closed here', () => fireEvent.click(dismissButton())],
    ['dismissed in another tab', () => writeStorage({ reviewPrompt: 'done' })],
  ])('hands focus back when it is %s while holding focus', async (_, hide) => {
    stored.reviewPrompt = 10;
    const returnFocus = await renderPrompt();
    dismissButton().focus();
    await act(async () => { await hide(); });
    expect(rateLink()).not.toBeInTheDocument();
    expect(returnFocus).toHaveBeenCalledTimes(1);
  });

  it('leaves focus alone when it was elsewhere', async () => {
    stored.reviewPrompt = 10;
    const returnFocus = await renderPrompt();
    await act(() => writeStorage({ reviewPrompt: 'done' }));
    expect(rateLink()).not.toBeInTheDocument();
    expect(returnFocus).not.toHaveBeenCalled();
  });

  it('stays after a right-click, which only opens the context menu', async () => {
    stored.reviewPrompt = 10;
    await renderPrompt();
    await act(async () => { fireEvent(rateLink()!, new MouseEvent('auxclick', { bubbles: true, button: 2 })); });
    expect(rateLink()).toBeInTheDocument();
    expect(stored.reviewPrompt).toBe(10);
  });

  it('says so and stays, so it can be dismissed again, when saving the dismissal fails', async () => {
    stored.reviewPrompt = 10;
    const returnFocus = await renderPrompt();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const toastError = vi.spyOn(toast, 'error');
    vi.mocked(chrome.storage.local.set).mockRejectedValueOnce(new Error('QUOTA_BYTES'));
    dismissButton().focus();
    await act(async () => { fireEvent.click(dismissButton()); });
    expect(rateLink()).toBeInTheDocument();
    expect(toastError).toHaveBeenCalledWith("Couldn't save. Please try again.");
    expect(returnFocus).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(dismissButton()); });
    expect(rateLink()).not.toBeInTheDocument();
    expect(stored.reviewPrompt).toBe('done');
    expect(returnFocus).toHaveBeenCalledTimes(1);
  });

  it('is not shown once done', async () => {
    stored.reviewPrompt = 'done';
    await renderPrompt();
    expect(rateLink()).not.toBeInTheDocument();
  });

  it('is not shown in Edge, which has no listing yet', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(`${CHROME_UA} Edg/131.0.0.0`);
    stored.reviewPrompt = 10;
    await renderPrompt();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
