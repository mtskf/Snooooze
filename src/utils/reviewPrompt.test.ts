import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REVIEW_PROMPT_KEY,
  countSnoozeForReviewPrompt,
  dismissReviewPrompt,
  isReviewPromptDue,
} from './reviewPrompt';

let stored: Record<string, unknown>;

const isDue = () => isReviewPromptDue(stored[REVIEW_PROMPT_KEY]);
const countSnoozes = (n: number) => Promise.all(Array.from({ length: n }, () => countSnoozeForReviewPrompt()));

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
});

describe('review prompt counter', () => {
  // Literal counts: the spec says 10, so a changed constant must turn these red
  it('is not due after 9 snoozes and due after the 10th, even when they arrive at once', async () => {
    // A window snooze sends one message per tab, so the counts run concurrently
    await countSnoozes(9);
    expect(isDue()).toBe(false);
    await countSnoozes(1);
    expect(isDue()).toBe(true);
  });

  it('is never due again once dismissed', async () => {
    await countSnoozes(10);
    await dismissReviewPrompt();
    await countSnoozes(10);
    expect(isDue()).toBe(false);
  });

  it('stops writing once the prompt is due', async () => {
    await countSnoozes(10);
    vi.mocked(chrome.storage.local.set).mockClear();
    await countSnoozes(3);
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it('never rejects when storage fails, so a snooze is not reported as failed', async () => {
    vi.mocked(chrome.storage.local.get).mockRejectedValueOnce(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(countSnoozeForReviewPrompt()).resolves.toBeUndefined();
    // The chain survives the failure
    await countSnoozes(10);
    expect(isDue()).toBe(true);
  });
});
