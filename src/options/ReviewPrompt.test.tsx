import { act, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewPrompt from './ReviewPrompt';
import { REVIEW_PROMPT_KEY, REVIEW_PROMPT_THRESHOLD } from '@/utils/reviewPrompt';

const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REVIEWS_URL = 'https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk/reviews';

let stored: Record<string, unknown>;

beforeEach(() => {
  stored = {};
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
        set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(stored, items); }),
      },
    },
  });
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_UA);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Waits for the storage read, so a prompt that is not shown is really absent
const renderPrompt = async (onDismissed = vi.fn()) => {
  await act(async () => {
    render(<ReviewPrompt onDismissed={onDismissed} />);
  });
  return onDismissed;
};

const rateLink = () => screen.queryByRole('link', { name: /rate on the chrome web store/i });

describe('ReviewPrompt', () => {
  it('is not shown before the threshold', async () => {
    stored[REVIEW_PROMPT_KEY] = REVIEW_PROMPT_THRESHOLD - 1;
    await renderPrompt();
    expect(rateLink()).not.toBeInTheDocument();
  });

  it('is shown at the threshold, linking to the store reviews in a new tab', async () => {
    stored[REVIEW_PROMPT_KEY] = REVIEW_PROMPT_THRESHOLD;
    await renderPrompt();
    const link = await screen.findByRole('link', { name: /rate on the chrome web store/i });
    expect(link).toHaveAttribute('href', REVIEWS_URL);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('is gone for good after following the link', async () => {
    stored[REVIEW_PROMPT_KEY] = REVIEW_PROMPT_THRESHOLD;
    const onDismissed = await renderPrompt();
    fireEvent.click(await screen.findByRole('link', { name: /rate on the chrome web store/i }));
    expect(rateLink()).not.toBeInTheDocument();
    expect(onDismissed).toHaveBeenCalled();
    expect(stored[REVIEW_PROMPT_KEY]).toBe('done');
  });

  it('is gone for good after closing it', async () => {
    stored[REVIEW_PROMPT_KEY] = REVIEW_PROMPT_THRESHOLD;
    const onDismissed = await renderPrompt();
    fireEvent.click(await screen.findByRole('button', { name: /dismiss rating request/i }));
    expect(rateLink()).not.toBeInTheDocument();
    expect(onDismissed).toHaveBeenCalled();
    expect(stored[REVIEW_PROMPT_KEY]).toBe('done');
  });

  it('is not shown once done', async () => {
    stored[REVIEW_PROMPT_KEY] = 'done';
    await renderPrompt();
    expect(rateLink()).not.toBeInTheDocument();
  });

  it('is not shown in Edge, which has no listing yet', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(`${CHROME_UA} Edg/131.0.0.0`);
    stored[REVIEW_PROMPT_KEY] = REVIEW_PROMPT_THRESHOLD;
    await renderPrompt();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
