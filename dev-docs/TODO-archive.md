# TODO archive

Completed / superseded entries moved out of the active TODO file. Newest first.

## ✅ Completed
- [x] 🚨 🐛 [S] **通知アイコンが実ブラウザでまだ読めない（#154 の修正漏れ）** (PR #163) - `NOTIFICATION_ICON_URL = 'assets/icons/icon128.png'`（`constants.ts:93`）は相対パスで、service worker（ビルド後 `assets/background.js`）の場所を基準に解決されて `/assets/assets/icons/icon128.png` になる。実 Chromium 149 で `notifications.create` が "Unable to download all specified images" で失敗する。アイコン自体は取得でき、`runtime.getURL(...)` か先頭 `/` 付きなら成功する（2026-11-30 スモークテスト、証拠は scratchpad の smoke/evidence.log）。#154 のテストは `public/` にファイルがあることしか見ていないので green のまま残った。影響: 復元失敗・リカバリー・容量警告の通知が出ない（`snoozeLogic.ts:53, :763`、`serviceWorker.ts:115`）。対応: `iconUrl` を `runtime.getURL(NOTIFICATION_ICON_URL)` で渡す。テストは `getURL` 経由の絶対 URL を渡していることを pin する。Done when: 実ブラウザで 3 種の通知が出る（E2E 必須）
- [x] ⚠️ 🐛 [S] **起動時にアラームを再作成していない** - `serviceWorker.ts:25-40`。`onStartup` で `popCheck` アラームの存在を確認せず、`onInstalled` でも `initStorage()` の後に作成するため、`initStorage` が throw すると復元が一切動かなくなる。対応: 両リスナーで `initStorage` より前に `alarms.get` → 無ければ作成 (PR #158)
- [x] ⚠️ ✨ [S] **ポップアップ直後にショートカットが効かない** (PR #152) - `Popup.tsx`。ショートカットが service worker への GET_SETTINGS 往復（cold start 含む）が終わるまで無反応。対応: ポップアップは `chrome.storage.local` から直接読む（`getSettingsWithDefaults`）。設定が届くまでは Pick Date / Inbox / Settings を含む全ショートカットを空にする（デフォルトを先に有効にすると、キーを入れ替えているユーザーで誤動作しうるため）
- [x] 💡✨[S] Favicon欠落時のフォールバック: `SnoozedList` で `favicon` が無い/読込エラー時にGlobeアイコンを表示。
- [x] ⚠️✨[S] Undo削除: グループ/タブ削除後に5秒間「元に戻す」トーストを表示。誤削除防止。
- [x] 💡 🔧 [S] **重複コード統合** - `getHex` が `Options.tsx` と `SnoozedList.tsx` で重複 → `utils/colorUtils.ts` に共通化
- [x] ⚠️ 🐛 [S] **非復元URLのサニタイズ漏れ** - `sanitizeSnoozedTabsV2` で `isRestorableUrl` を適用し、インポート/復元時に chrome:// 等を除外
- [x] 🚨 🐛 [S] **storageLock未適用の書き込み経路 (ユーザー操作)** - `importTabs`, `setSnoozedTabs` が `storageLock` を経由せず `popCheck`/`snooze` と競合しうる。ロック経由に統一
- [x] 💡 🔧 [S] **ドキュメント更新** - ARCHITECTURE/SPEC を現行TS実装に合わせて更新（React 18、.ts拡張子、storageLockパターン）
- [x] 💡 🧪 [S] **serviceWorker結合テスト** - `onInstalled`/`onStartup` での `initStorage` ・アラーム登録・通知処理の確認
- [x] 🚨 🐛 [S] **Firefox ビルドが動かない** - `public/manifest.firefox.json:21, :25, :29` の popup / options が `dist/` に無いパスを指す。background は `service_worker` 指定で `"type": "module"` も無い（未検証: Firefox MV3 は `background.scripts` を要求）。対応: `src/...` のパスと `"background": {"scripts": [...], "type": "module"}` に修正。サポートしないなら manifest と `build:firefox` を削除 (PR #157)
- [x] 🚨 🐛 [S] **オプションページの URL が存在しないパス** - `Popup.tsx:355`、`useKeyboardNavigation.ts:155`、`serviceWorker.ts:130, :133` が `options/index.html` を開くが、ビルド後の実体は `src/options/index.html`。設定ボタン・`,` ショートカット・通知クリックがすべてエラーページになり、FailedTabsDialog に到達できない。対応: 共有定数 1 箇所にまとめる。`useKeyboardNavigation.test.tsx:184` と `serviceWorker.test.ts:88-114` が誤った値を pin しているので合わせて直す (PR #155)
- [x] 🚨 🐛 [S] **通知アイコンのパス誤りで復元タブが無限に再オープンしうる** - `snoozeLogic.ts:55, :763` と `serviceWorker.ts:106` の `iconUrl: 'assets/icon128.png'` はビルドに存在しない（実体は `assets/icons/icon128.png`）。`notifications.create` が失敗すると（未検証: Chrome は画像を読めないと reject する）、`restoreTabs` の `handleFailedTabs`（:686）が cleanup（:690）より前で throw し、復元済みタブが storage から消えず毎分再オープンされる。storage 警告・リカバリー通知も表示されない。対応: パスを直し、cleanup を通知より先かつ finally で実行。`popCheck` に catch を追加 (PR #154)

## 🗑 Resolved / Invalid
- ~~⚠️ 🐛 復元先ウィンドウの種類を絞っていない~~ — INVALID: 実機（Chromium 145.0.7632.6、拡張をロードしアラームで `popCheck`）で再現しない。popup に `tabs.create({windowId})` しても Chrome が normal window に振り替える（無ければ作る）ため、3 回失敗も再スケジュールも起きない。devtools は `getLastFocused()` の既定で対象外。`windowTypes: ['normal']` を付けると popup だけの時に `windows.create({})` の fallback に入り、空の `chrome://newtab/` が 1 枚増える（悪化）。未検証: 他の Chromium 系ブラウザ、旧 Chrome、`app` window、incognito。実環境で再スケジュールのループが報告されたら再オープン
- ~~⚠️ 🐛 `popCheck` の二重実行~~ — RESOLVED: #154 で `isRestoring = true` が最初の await より前に移り、二重実行の窓は無くなった
