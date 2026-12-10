<div align="center">
  <img src="src/assets/logo.svg" alt="Snooooze logo" height="120" />
  <h1>Snooooze</h1>
  <p><strong>Close a tab now. It reopens when you say.</strong></p>
  <p>
    <a href="https://chromewebstore.google.com/detail/snooooze/gncjidjnndmkohhhnijekcjiakmllonk">Add to Chrome</a>
    &nbsp;·&nbsp;
    <a href="https://mtskf.github.io/Snooooze/">Website</a>
    &nbsp;·&nbsp;
    <a href="https://github.com/mtskf/Snooooze/issues">Report an issue</a>
  </p>
</div>

Snooooze is a Chrome extension. Snooze a tab and it closes, then reopens at the time you chose, such as tomorrow morning or next Monday. It's free and open source. Your tabs are stored on your computer, and there's no account.

## What it does

- Each snooze time has its own key, so snoozing a tab is one key press. You can change the keys in Options.
- Hold Shift with any key to snooze every tab in the window. They come back together in a new window.
- If a tab comes due while Chrome is closed or your computer is asleep, it opens once Chrome is running and you're back online.
- Tomorrow means 8:00 AM and this evening means 5:00 PM, unless you set other times in Options.
- Options lists every snoozed tab. You can search the list, open a tab early or delete it, and Undo brings back one you deleted by mistake.
- Export saves your snoozed tabs to a JSON file, and Import loads them back, on this computer or another one.

Only ordinary web pages (http and https) can be snoozed. Chrome's own pages, such as Settings, stay open.

Snoozed tabs, settings and a count of snoozes (used once, to ask for a store rating) are kept in Chrome's storage on your own computer. There's no server and no tracking. See the [privacy policy](https://mtskf.github.io/Snooooze/privacy.html).

## Keys

Open the popup by clicking the toolbar icon, or with the suggested shortcut: `Cmd` + `.` on a Mac, `Ctrl` + `.` on Windows and Linux (see below if it isn't bound). Then press one key:

| Key | Snooze until |
| :-- | :-- |
| `L` | Later today (in an hour) |
| `E` | This evening |
| `T` | Tomorrow |
| `S` | This weekend |
| `N` | Next Monday |
| `W` | In a week |
| `M` | In a month |
| `P` | Pick a date |

Hold `Shift` with any of these to snooze the whole window.

Each row shows when it will reopen; Pick Date shows your start-of-day time. If a row's time has just moved on (Later today a minute later, or This morning now tomorrow's), the first press updates the row instead of snoozing, and the next press snoozes at the new time. This evening disappears once your end of day has passed.

The letters can be changed in Options. The popup shortcut is set by the browser, at `chrome://extensions/shortcuts` (`edge://extensions/shortcuts` in Microsoft Edge). `Cmd` / `Ctrl` + `.` is only the suggested key, and the browser may leave it unbound. If Options shows the shortcut as "Not set", check that page and pick a key if the field is blank.

## Development

You need Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` (required by jsdom 31) and [pnpm](https://pnpm.io/).

```bash
git clone https://github.com/mtskf/Snooooze.git
cd Snooooze
pnpm install
pnpm build
```

Then load the build in Chrome:

1. Open `chrome://extensions`.
2. Turn on Developer mode (top right).
3. Click Load unpacked and choose the `dist` folder.

After a change, run `pnpm build` again and click the reload button on the extension's card. `pnpm dev` starts a plain Vite server and doesn't produce an extension you can load.

| Command | What it does |
| :-- | :-- |
| `pnpm exec vitest run` | Run the tests once (`pnpm test` keeps watching) |
| `pnpm typecheck` | Check types |
| `pnpm build` | Build the extension into `dist/` |

How the extension works inside, and why it's built that way, is written up in [`dev-docs/`](dev-docs/): [ARCHITECTURE.md](dev-docs/ARCHITECTURE.md), [SPEC.md](dev-docs/SPEC.md) and [DECISIONS.md](dev-docs/DECISIONS.md).

## Releasing

1. Set the new version in `package.json`, `public/manifest.json`, `docs/index.html` (the footer and `softwareVersion` in the JSON-LD) and the footer of `docs/ja/index.html`.
2. Add the release to [`dev-docs/CHANGELOG.md`](dev-docs/CHANGELOG.md).
3. Run `pnpm install --frozen-lockfile`, so the build uses exactly the locked dependencies.
4. Run `pnpm build`.
5. Zip the contents of `dist`: `cd dist && zip -r ../release/snooooze-vX.Y.Z.zip .`
6. Upload the zip from `release/` in the Chrome Web Store developer dashboard.
7. Upload the same zip to Microsoft Edge Add-ons in [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview). Certification can take up to seven business days.
   - Update: select the extension, upload the zip on its Packages page, then click Publish.
   - First submission: before submitting, load the build in Edge and run these checks (the load, the shortcut page, and the popup, options, snooze and restore via `pnpm e2e` with `CHROME_FOR_TESTING` set to Edge are done; alarm, notification, shortcut assignment and privacy remain, ADR-033), then note the results in the Edge follow-up in [`dev-docs/TODO.md`](dev-docs/TODO.md):
     - Shortcut and alarm: a fresh Edge install may leave the global shortcut unbound; `edge://extensions/shortcuts` then shows the suggested key greyed out and Options shows "Not set" (ADR-033). If so, assign a key on that page, switch back to Options and check that it shows the same key. Then, on an ordinary http(s) tab, open the popup with that shortcut and press `L` while it is open, leave Edge running past the due time, and confirm the tab reopens without restarting Edge.
     - Notification: in the service worker's DevTools console, run `chrome.notifications.create({ type: 'basic', iconUrl: chrome.runtime.getURL('assets/icons/icon128.png'), title: 'Snooooze', message: 'test' })` and confirm the notification shows with the icon. This only proves Edge shows notifications with the extension's icon; the extension's own failed-restore notice and its click-through to the failed tabs list are covered by unit tests on mocks, because a restore failure is hard to cause by hand, and stay unverified in Edge.
     - Privacy policy: the shared page is browser-neutral by choice, while Microsoft's policy 1.5.2 says it should mainly refer to Edge. Ask Microsoft's extension developer support (see the [support section](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension#support) of the guide) whether the shared URL is fine, and note the answer in the Edge follow-up. If they say no, add an Edge-facing introduction before submitting; certification has the final say either way.
     - Submit: choose Create new extension, upload the zip, fill in Availability, Properties, Privacy and Store listings, then click Publish. That opens the certification page: add any testing notes and click Publish again to submit. Microsoft's [publishing guide](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) has each step.

Both stores take their title and summary from `public/_locales/` (ADR-032) and share one listing text per language (ADR-033):

| Listing field | Source |
| :-- | :-- |
| Description | `docs/STORE_DESCRIPTION.txt`, `docs/STORE_DESCRIPTION.ja.txt` |
| Search terms (Edge only) | `docs/STORE_SEARCH_TERMS.txt`, `docs/STORE_SEARCH_TERMS.ja.txt`, one term per line |
| Logo (Edge, per language) | `public/assets/icons/icon128.png` (Edge's minimum size) |
| Promo tile and screenshots | `docs/store/` |
| Privacy policy | https://mtskf.github.io/Snooooze/privacy.html |

## Support

If Snooooze saves you some tabs, you can [buy me a coffee](https://www.buymeacoffee.com/mtskf).

## License

MIT © [mtskf](https://github.com/mtskf). See [LICENSE](LICENSE).
