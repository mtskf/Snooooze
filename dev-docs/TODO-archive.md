# TODO archive

Completed / superseded entries moved out of the active TODO file. Newest first.

## ✅ Completed
- [x] 🚨 🐛 [S] **Firefox ビルドが動かない** - `public/manifest.firefox.json:21, :25, :29` の popup / options が `dist/` に無いパスを指す。background は `service_worker` 指定で `"type": "module"` も無い（未検証: Firefox MV3 は `background.scripts` を要求）。対応: `src/...` のパスと `"background": {"scripts": [...], "type": "module"}` に修正。サポートしないなら manifest と `build:firefox` を削除 (PR #157)
- [x] 🚨 🐛 [S] **オプションページの URL が存在しないパス** - `Popup.tsx:355`、`useKeyboardNavigation.ts:155`、`serviceWorker.ts:130, :133` が `options/index.html` を開くが、ビルド後の実体は `src/options/index.html`。設定ボタン・`,` ショートカット・通知クリックがすべてエラーページになり、FailedTabsDialog に到達できない。対応: 共有定数 1 箇所にまとめる。`useKeyboardNavigation.test.tsx:184` と `serviceWorker.test.ts:88-114` が誤った値を pin しているので合わせて直す (PR #155)
- [x] 🚨 🐛 [S] **通知アイコンのパス誤りで復元タブが無限に再オープンしうる** - `snoozeLogic.ts:55, :763` と `serviceWorker.ts:106` の `iconUrl: 'assets/icon128.png'` はビルドに存在しない（実体は `assets/icons/icon128.png`）。`notifications.create` が失敗すると（未検証: Chrome は画像を読めないと reject する）、`restoreTabs` の `handleFailedTabs`（:686）が cleanup（:690）より前で throw し、復元済みタブが storage から消えず毎分再オープンされる。storage 警告・リカバリー通知も表示されない。対応: パスを直し、cleanup を通知より先かつ finally で実行。`popCheck` に catch を追加 (PR #154)
