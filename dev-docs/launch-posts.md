# Launch post drafts

Drafts for announcing Snooooze on Product Hunt, Reddit (r/chrome_extensions) and Show HN. Nothing here has been posted. A person posts each one from their own account, after a GO.

Why this file exists: the posts must say the same thing as the store listing (`docs/STORE_DESCRIPTION.txt`) and show the same screenshots (`docs/store/`). Where the code is more exact than the listing, the facts list below follows the code. If the listing or the screenshots change, update these drafts in the same PR.

The angle in every post: built for Manifest V3, no account, and your tabs stay on your computer.

These are notes to post from, not text to paste. Rewrite them in your own words before posting, and above all on HN, whose guidelines don't allow generated or AI-edited posts and comments. The opening stories ("I kept a lot of tabs open...") are placeholders: make them yours.

## Facts every post must keep true

Check each claim against the listing before posting. Do not add claims that are not in it.

- Free and open source, MIT licence.
- Snoozed tabs and settings live in the browser's storage on your computer. No account, no server, no tracking.
- The one thing loaded from the web is the favicon of each saved tab, shown on the extension's own pages (the snoozed list, and the list of tabs that failed to reopen), over HTTPS with no referrer. Say this if anyone asks "does anything leave my machine?".
- A count of snoozes is stored locally, used once to ask for a store rating (README). It never leaves the computer.
- Permissions: `alarms`, `storage`, `notifications`, `tabs` (`public/manifest.json`).
- Only http and https pages can be snoozed. Snoozing a window snoozes its http/https tabs; tabs like `chrome://settings` stay open.
- Snooze times use a morning time of 8:00 AM by default, which can be changed in Options. Before that time the T preset is labelled "This morning" and means the same day; after it, "Tomorrow". "This evening" is shown only until the evening time. "This weekend" starts on Saturday by default (a saved setting with no Options control).
- The keys (L, E, T, S, N, W, M, P) are defaults and can be changed in Options. A preset key snoozes the selected tabs (usually just the current one); Shift + key snoozes the window's http/https tabs. P opens a calendar, and the snooze happens once a date is picked.
- The posts below keep key details out on purpose, so they can't go stale or overpromise. Answer specifics in comments from this list.
- The time you pick is when a tab becomes due. Due tabs are reopened by a check on a `chrome.alarms` alarm with a one-minute interval (plus one shortly after the browser starts). Chrome can delay alarms, and a check skips while offline or while another restore is running, so a due tab reopens on a later check while the browser is running and online. The posts say "after" the time, not "at" it.
- Built on Manifest V3 (service worker, `chrome.alarms`). Do not promise it will keep working forever, and do not name or criticise other snooze extensions.

## Links

- Chrome Web Store: https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk
- Website: https://mtskf.github.io/Snooooze/
- Source: https://github.com/mtskf/Snooooze
- Privacy policy: https://mtskf.github.io/Snooooze/privacy.html
- Product Hunt product page: https://www.producthunt.com/products/snooooze

## Screenshots

All from `docs/store/`, the same files as the store listing.

| File | Shows |
| :-- | :-- |
| `screenshot-1-snooze.png` | The popup: one key per snooze time |
| `screenshot-2-window.png` | Snoozing a window's web pages so they reopen together in a new window |
| `screenshot-3-list.png` | The snoozed list, grouped by the day each tab comes back |
| `screenshot-4-settings.png` | Settings: times and keys |
| `screenshot-5-themes.png` | The three colour themes |
| `promo-tile-440x280.png` | Promo tile |
| `marquee-1400x560.png` | Marquee promo tile (the promo tile at twice the size) |

## Before posting

- [ ] The store listing is live with the current version and screenshots.
- [ ] The store listing says tabs open "at the time you pick"; the posts say "after" it (see the timing fact). Decide whether to align the listing too (a separate store-listing change).
- [ ] The store listing and `docs/privacy.html` mention only the snoozed list as loading favicons; the failed-restore list does too. Align them before posting so the posts and the listing say the same.
- [ ] Re-read the subreddit's rules on the day of posting. They change. When this was written (2026-12-04) they were checked only by Codex, not first-hand.
- [ ] Show HN rules (read 2026-12-04, https://news.ycombinator.com/showhn.html): the title starts with "Show HN", it must be something you made and are around to discuss, and people can try it without signing up. Don't ask anyone to upvote or comment.
- [ ] Be free to answer comments for the first few hours after each post.
- [ ] Space the posts out (a day or more apart) so each one gets your attention.

### Why there is no r/productivity post

The TODO entry listed r/productivity. Its rule 2 bans self-promotion, even in reply to someone asking for a tool, and a pinned moderator notice warns of an instant ban (reported by Codex on 2026-12-04; not checked first-hand, the page could not be fetched here). A "here's my habit" post that ends with a link to your own extension is still self-promotion, so there is no draft. Re-check the rules before ever posting there.

---

## Product Hunt

Tagline (60 characters max, this is 35):

> Close a tab now. Get it back later.

Description (this is 223 characters; check the limit in the launch editor, which a reviewer reported as 500):

> Snooooze closes a tab and brings it back later: this evening, tomorrow, next Monday. Pick a time with one key press, or snooze a window's tabs together. Free and open source. No account, and your tabs stay on your computer.

Gallery: `screenshot-1-snooze.png`, `screenshot-2-window.png`, `screenshot-3-list.png`, `screenshot-4-settings.png`, `screenshot-5-themes.png`. Thumbnail: the icon (`public/assets/icons/icon128.png`).

Topics: Chrome Extensions, Productivity, Open Source.

Maker's first comment:

> Hi Product Hunt 👋
>
> I kept a lot of tabs open because I'd need them "later". Most of them I needed at a particular time: a PR to check tomorrow, an article for the weekend, a form for next Monday. So I built Snooooze.
>
> Click the toolbar icon or press the suggested Cmd + . (Ctrl + . on Windows and Linux), then pick a time with one key. The tab closes, and Snooooze reopens it after that time. Hold Shift and the window's web pages go together, then come back together in a new window.
>
> A few things I cared about:
>
> - No account and no server. Your tabs are kept in the browser's storage on your own computer.
> - Built for Manifest V3, Chrome's current extension platform.
> - If the time passes while Chrome is closed or you're offline, the tab reopens on a later check, once Chrome is running and you're online.
> - Export and import as JSON, so moving to a new computer is easy.
>
> It's free and MIT-licensed. I'd love to hear what's missing. I'm also thinking about repeating snoozes ("every Monday at 9"), so tell me if you'd use that.

## Reddit: r/chrome_extensions

Post as a text post from the maker's account with the Self Promotion flair (reported by Codex; check the flair list when posting). Say plainly that you made it.

Title:

> I made Snooooze so I could snooze a window full of tabs and get them back together tomorrow

Body:

> I built Snooooze because I had too many tabs open "for later".
>
> You snooze a tab and it closes, then Snooooze reopens it after the time you picked. Open the popup from the toolbar icon or the suggested Cmd/Ctrl + . shortcut and pick a time with one key (later today, this evening, tomorrow, the weekend, next Monday, a week or a month), or open a calendar to pick a date. Keys can be changed in Options. Hold Shift to snooze the window's web pages together; they come back in a new window. Browser pages like Settings stay open.
>
> Some details:
>
> - Manifest V3: a service worker and `chrome.alarms`. If a tab comes due while Chrome is closed or the computer is asleep, it reopens on a later check, once Chrome is running and you're online.
> - No account, no server, no tracking. Your snoozed tabs stay on this computer. The extension's pages load site icons over HTTPS without sending a referrer.
> - Permissions: `tabs`, `storage`, `alarms`, `notifications`.
> - Options lists every snoozed tab, with search, open early, delete and undo. Export/import as JSON.
>
> Chrome Web Store: https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk
> Source (MIT): https://github.com/mtskf/Snooooze
>
> Feedback welcome, especially bugs and anything that feels slow.

Image: `screenshot-2-window.png` (matches the title) if image posts are allowed; otherwise keep it a text post.

## Show HN

Title (80 characters max, this is 55):

> Show HN: Snooooze – Snooze Chrome tabs until a set time

URL: https://github.com/mtskf/Snooooze (the README has "Add to Chrome" at the top, and HN readers like to see the source).

First comment, posted straight after submitting. Write it yourself; the points below are what it should cover:

> Hi HN. Snooooze is a Chrome extension that closes a tab and reopens it after a time you pick: tomorrow morning, next Monday, a date. The toolbar icon or the suggested Cmd/Ctrl + . shortcut opens the popup, one key picks a preset time or opens a calendar, Shift snoozes the window's http/https tabs and brings them back together in a new window.
>
> I wanted something with no account and no server, built for Manifest V3. Snoozed tabs and settings are kept in the browser's local storage. The extension's own pages make one kind of network request: the saved tabs' favicons, in the snoozed list and the failed-restore list, over HTTPS with no referrer. (A restored tab loads its site, of course.)
>
> A few things were more interesting than I expected:
>
> - MV3 service workers stop when idle, so a snooze can't live in a timer. Each snoozed item's due time is stored, and a periodic `chrome.alarms` check reopens the due ones. Tabs that came due while the laptop was asleep reopen on a later check, once Chrome is running and online.
> - Every read and write of the snoozed-tab records goes through one promise-chain lock, so a snooze from the popup and a restore from the alarm can't overwrite each other.
> - A tab is closed only after its snooze has been written.
> - The snoozed-tab records are validated on every read. The extension repairs what it can and uses its local backup when a usable copy is there.
>
> Store: https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk
>
> React, TypeScript, Vite, MIT licence. Happy to answer questions about MV3 or the design.
