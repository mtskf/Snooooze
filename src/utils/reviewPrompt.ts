import { storage } from './ChromeApi';

// The one-time review request on the Options page. A single local key, never synced or sent:
// the number of tabs snoozed so far, or 'done' once the request has been followed or dismissed.
export const REVIEW_PROMPT_KEY = 'reviewPrompt';
export const REVIEW_PROMPT_THRESHOLD = 10;

export const isReviewPromptDue = (value: unknown): boolean =>
  typeof value === 'number' && value >= REVIEW_PROMPT_THRESHOLD;

// A window snooze sends one message per tab, so counts are queued to avoid losing increments.
let counting: Promise<void> = Promise.resolve();

/**
 * Counts one saved snooze. Best effort: it never rejects, so a counting failure cannot turn
 * a snooze that was saved into a reported failure.
 */
export function countSnoozeForReviewPrompt(): Promise<void> {
  counting = counting.then(async () => {
    const value = (await storage.getLocal(REVIEW_PROMPT_KEY))[REVIEW_PROMPT_KEY];
    // Stop at the threshold ('done' is not a number), so nothing is written after that
    if (value === 'done' || isReviewPromptDue(value)) return;
    const count = typeof value === 'number' ? value : 0;
    await storage.setLocal({ [REVIEW_PROMPT_KEY]: count + 1 });
  }).catch((error) => {
    console.error('Failed to count snooze for the review prompt:', error);
  });
  return counting;
}

export function dismissReviewPrompt(): Promise<void> {
  return storage.setLocal({ [REVIEW_PROMPT_KEY]: 'done' });
}
