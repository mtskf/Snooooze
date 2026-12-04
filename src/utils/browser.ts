// The same build ships to the Chrome Web Store and Edge Add-ons (ADR-033).
// Edge is told apart by the `Edg/` token, which it keeps in its reduced user agent.
const isEdge = (userAgent: string): boolean => userAgent.includes('Edg/');

export const extensionShortcutsUrl = (userAgent: string = navigator.userAgent): string =>
  isEdge(userAgent) ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts';
