# TODO archive

Completed / superseded entries moved out of the active TODO file. Newest first.

## ✅ Completed
- [x] 🚨 🐛 [S] **通知アイコンのパス誤りで復元タブが無限に再オープンしうる** - `snoozeLogic.ts:55, :763` と `serviceWorker.ts:106` の `iconUrl: 'assets/icon128.png'` はビルドに存在しない（実体は `assets/icons/icon128.png`）。`notifications.create` が失敗すると（未検証: Chrome は画像を読めないと reject する）、`restoreTabs` の `handleFailedTabs`（:686）が cleanup（:690）より前で throw し、復元済みタブが storage から消えず毎分再オープンされる。storage 警告・リカバリー通知も表示されない。対応: パスを直し、cleanup を通知より先かつ finally で実行。`popCheck` に catch を追加 (PR #154)
