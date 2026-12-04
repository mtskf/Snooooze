// The same build ships to the Chrome Web Store and Edge Add-ons (ADR-033).
// Edge is told apart by the `Edg/` token, which it keeps in its reduced user agent.
const isEdge = (userAgent: string): boolean => userAgent.includes('Edg/');

export const extensionShortcutsUrl = (userAgent: string = navigator.userAgent): string =>
  isEdge(userAgent) ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts';

export interface StoreReviewLink {
  url: string;
  storeName: string;
}

const CHROME_WEB_STORE_REVIEWS: StoreReviewLink = {
  url: 'https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk/reviews',
  storeName: 'Chrome Web Store',
};

// Edge has no listing yet, so it gets no link and no review prompt; add its page here once listed.
export const storeReviewLink = (userAgent: string = navigator.userAgent): StoreReviewLink | null =>
  isEdge(userAgent) ? null : CHROME_WEB_STORE_REVIEWS;
