# TODO

> [!IMPORTANT]
> **Priority順でソート。シンプルさ優先、過度な抽象化は避ける。**

**凡例**: 🚨 High | ⚠️ Medium | 💡 Low · ✨ Feature | 🔧 Refactor | 🐛 Bug | 🧪 Test · [S] Small | [M] Medium | [L] Large

---

## Active

(No active tasks)

## Completed

- [x] 💡✨[S] Favicon欠落時のフォールバック: `SnoozedList` で `favicon` が無い/読込エラー時にGlobeアイコンを表示。

- [x] ⚠️✨[S] Undo削除: グループ/タブ削除後に5秒間「元に戻す」トーストを表示。誤削除防止。
- [x] 💡 🔧 [S] **重複コード統合** - `getHex` が `Options.tsx` と `SnoozedList.tsx` で重複 → `utils/colorUtils.ts` に共通化
- [x] ⚠️ 🐛 [S] **非復元URLのサニタイズ漏れ** - `sanitizeSnoozedTabsV2` で `isRestorableUrl` を適用し、インポート/復元時に chrome:// 等を除外
- [x] 🚨 🐛 [S] **storageLock未適用の書き込み経路 (ユーザー操作)** - `importTabs`, `setSnoozedTabs` が `storageLock` を経由せず `popCheck`/`snooze` と競合しうる。ロック経由に統一
- [x] 💡 🔧 [S] **ドキュメント更新** - ARCHITECTURE/SPEC を現行TS実装に合わせて更新（React 18、.ts拡張子、storageLockパターン）
- [x] 💡 🧪 [S] **serviceWorker結合テスト** - `onInstalled`/`onStartup` での `initStorage` ・アラーム登録・通知処理の確認


## Backlog

> 2026-11-30 フルコードレビュー起票分。行番号は起票時点（±2 行）。「未検証」は実ブラウザで未確認のもの。

### 🚨 High

- [ ] 🚧 🚨 🐛 [S] **通知アイコンのパス誤りで復元タブが無限に再オープンしうる** - `snoozeLogic.ts:55, :763` と `serviceWorker.ts:106` の `iconUrl: 'assets/icon128.png'` はビルドに存在しない（実体は `assets/icons/icon128.png`）。`notifications.create` が失敗すると（未検証: Chrome は画像を読めないと reject する）、`restoreTabs` の `handleFailedTabs`（:686）が cleanup（:690）より前で throw し、復元済みタブが storage から消えず毎分再オープンされる。storage 警告・リカバリー通知も表示されない。対応: パスを直し、cleanup を通知より先かつ finally で実行。`popCheck` に catch を追加 (branch: fix/notification-icon-path)
- [ ] 🚨 🐛 [S] **オプションページの URL が存在しないパス** - `Popup.tsx:355`、`useKeyboardNavigation.ts:155`、`serviceWorker.ts:130, :133` が `options/index.html` を開くが、ビルド後の実体は `src/options/index.html`。設定ボタン・`,` ショートカット・通知クリックがすべてエラーページになり、FailedTabsDialog に到達できない。対応: 共有定数 1 箇所にまとめる。`useKeyboardNavigation.test.tsx:184` と `serviceWorker.test.ts:88-114` が誤った値を pin しているので合わせて直す
- [ ] 🚨 🐛 [S] **Firefox ビルドが動かない** - `public/manifest.firefox.json:21, :25, :29` の popup / options が `dist/` に無いパスを指す。background は `service_worker` 指定で `"type": "module"` も無い（未検証: Firefox MV3 は `background.scripts` を要求）。対応: `src/...` のパスと `"background": {"scripts": [...], "type": "module"}` に修正。サポートしないなら manifest と `build:firefox` を削除

### ⚠️ Medium

- [ ] ⚠️ 🐛 [S] **`popCheck` の二重実行** - `snoozeLogic.ts:561-584` で `isRestoring` の確認とセットの間に `await getStorageV2()` がある。起動時の `setTimeout` 経由の `popCheck` とアラームが重なると期限切れタブが 2 回開く。対応: 最初の await より前にフラグを立てる
- [ ] ⚠️ 🐛 [S] **起動時にアラームを再作成していない** - `serviceWorker.ts:25-40`。`onStartup` で `popCheck` アラームの存在を確認せず、`onInstalled` でも `initStorage()` の後に作成するため、`initStorage` が throw すると復元が一切動かなくなる。対応: 両リスナーで `initStorage` より前に `alarms.get` → 無ければ作成
- [ ] ⚠️ 🐛 [S] **復元先ウィンドウの種類を絞っていない** - `snoozeLogic.ts:653` の `windows.getLastFocused()` に `windowTypes` 指定が無い。最後にフォーカスしたのが popup / devtools ウィンドウだと `tabs.create` が 3 回とも失敗し、5 分ごとの再スケジュール＋通知が続く。対応: `{windowTypes: ['normal']}` を渡し、失敗時は `windows.create` にフォールバック
- [ ] ⚠️ 🐛 [M] **リカバリーが破損後にスヌーズしたタブを消す** - `snoozeLogic.ts:393` と `recoverFromBackup`（:330）。検証エラー時に現データを捨てて最新バックアップで全置換するため、破損後にスヌーズしたタブ（既に閉じている）が失われる。破損の入口の一つは :737 で、復元中に削除された item の ID を schedule に push する。対応: 現データを優先して修復する。ただし sanitize（`validation.ts:143-169`）は item を schedule と独立に残し、壊れた schedule バケットを捨てるので、「item が残った」だけで採用すると `popCheck` から見えない item ができる。各 item が有限な `popTime` の正規キーのバケットにちょうど 1 回だけ載っていることを検証する（`"NaN"` のような不正キーのバケットは sanitize を通るが、`popCheck` の `parseInt` で選ばれない）。この検証は起動時に、構造検証（`validateSnoozedTabsV2`）が通った場合も必ず行う。構造検証はバケットの形と item 参照しか見ず、`initStorage` は構造検証が落ちた時しかリカバリーに入らないため（`validation.ts:109-123`、`snoozeLogic.ts:391-397`）。載っていない・不正キーにしか無い item は自身の `popTime` から schedule を再構築し、現データから正しい schedule を作れない item だけバックアップを参照する。:737 に `if (v2Data.items[tab.id])` を追加。受入条件に「item は正しいが schedule バケットが壊れている」「item が不正なタイムスタンプキーのバケットにだけ載っていて、他に破損が無い」ケースを含める
- [ ] ⚠️ 🐛 [S] **全タブ失敗でもポップアップが閉じる** - `Popup.tsx:268-276`。SNOOZE がすべて reject しても `window.close()` され、ユーザーはスヌーズできたと思い込む。制限 URL も黙ってスキップされる。対応: 1 件以上成功した時だけ閉じ、それ以外は `isSnoozing` を戻してエラー表示
- [ ] ⚠️ 🐛 [S] **スヌーズの二重送信** - `Popup.tsx:212-241`、`useKeyboardNavigation.ts:162-166`。`isSnoozing` 中のオーバーレイはクリックしか防がず、キー連打で同じタブに SNOOZE が 2 回送られて重複 item ができる。対応: ref の in-flight フラグで先頭ガード
- [x] ⚠️ ✨ [S] **ポップアップ直後にショートカットが効かない** (PR #152) - `Popup.tsx`。ショートカットが service worker への GET_SETTINGS 往復（cold start 含む）が終わるまで無反応。対応: ポップアップは `chrome.storage.local` から直接読む（`getSettingsWithDefaults`）。設定が届くまでは Pick Date / Inbox / Settings を含む全ショートカットを空にする（デフォルトを先に有効にすると、キーを入れ替えているユーザーで誤動作しうるため）
- [ ] ⚠️ 🐛 [S] **Undo トーストと実削除のタイミングずれ** - `useUndoDelete.ts:83-109, :126-152`。実削除は固定 5 秒の `setTimeout` だが、sonner はホバー中・ページ非表示中にトーストのタイマーを止める。削除済みなのに Undo ボタンが残り、押しても戻らない。対応: トーストの `onAutoClose` / `onDismiss` で削除を駆動
- [ ] ⚠️ 🐛 [S] **オプションタブを閉じると保留中の削除が実行されない** - `useUndoDelete.ts:53-66`。unmount 時の flush はページ unload では走らない。削除後 5 秒以内にタブを閉じると item が残る。対応: `pagehide` でも flush するか、即削除＋ Undo を再挿入として実装
- [ ] ⚠️ 🐛 [S] **修飾キー付きの入力でもスヌーズが発火する** - `useKeyboardNavigation.ts:46-166` が `ctrlKey` / `metaKey` / `altKey` を見ていない。`Alt+T` 等でスヌーズされる（未検証: Chrome がポップアップより先に横取りする組み合わせの範囲）。対応: 修飾キーがあれば早期 return
- [ ] ⚠️ 🐛 [S] **カレンダーで過去日を選べる** - `Popup.tsx:430-439`。過去日が無効化されておらず、`snooze()` も過去の `popTime` を拒否しない。昨日や、start-day を過ぎた今日を選ぶと次のアラームですぐ戻る。対応: `disabled={{ before: today }}`、今日かつ start-day 経過後は翌 start-day に寄せるか無効化

### 💡 Low

- [ ] 💡 🔧 [S] **storageLock未適用の初期化経路** - `initStorage`, `recoverFromBackup` が `storageLock` を経由しない。`snoozeLogic.ts:401-404` の read→write の間にスヌーズが入ると上書きされ、閉じたタブが失われる（窓は小さい）。対応: read-modify-write を `storageLock` 内で実行
- [ ] 💡 🐛 [S] **`popTime` に NaN / Infinity が通る** - `messages.ts:86`、`snoozeLogic.ts:487` の `typeof popTime === 'number'`。start-day 設定が壊れていると `parseTimeString` が NaN を返し、タブは閉じるが schedule キーが `"NaN"` になり永久に復元されない。対応: `Number.isFinite` と設定の時刻文字列バリデーション
- [ ] 💡 🐛 [S] **インポート時に URL チェックを通らない経路** - `snoozeLogic.ts:259-263`。`isRestorableUrl` は構造が不正な時しか走らず、正しい V2 形式なら `chrome://` 等がそのまま保存され、復元失敗→再スケジュール→通知が 5 分ごとに続く。ブロックリスト（`constants.ts:76`）も `javascript:` `data:` `view-source:` `moz-extension:` を含まない。対応: インポートは常に sanitize し、allowlist（http / https / ftp）に変更
- [ ] 💡 🐛 [S] **手動グループ復元が自動復元と重複しうる** - `snoozeLogic.ts:796` の `restoreWindowGroup` が `isRestoring` とロックを見ない。`popCheck` と重なるとウィンドウが 2 つ開き、失敗時は部分的なウィンドウが残る（:816）。対応: 復元フラグを共有し、部分ウィンドウを閉じる
- [ ] 💡 🐛 [M] **タイムゾーン設定が一覧・カレンダー・表示ロジックに効いていない** - スヌーズ時刻は `settings.timezone` で計算するが、`selectors.ts:89` / `formatUtils.ts:26, :64` の日付グループと表示時刻、`Popup.tsx:221` の日付選択、`Popup.tsx:183-186` の This evening / This morning 判定はシステムのタイムゾーン。両者が違うと日付と時刻がずれる（SPEC は「All times use user's timezone」）。対応: 同じ zoned ヘルパーに統一
- [ ] 💡 🐛 [S] **削除失敗が成功として返る** - `snoozeLogic.ts:822-831, :835-852` が `.catch` でエラーを握りつぶし、書き込み失敗でも UI に成功を返す。対応: ロックは `storageLock = task.catch(() => {})` で保ちつつ task 自体を返す
- [ ] 💡 🐛 [S] **`setSettings` がマージせず全置換** - `snoozeLogic.ts:382`。`Options.tsx:86-90` で GET_SETTINGS が失敗すると `settings = {}` になり、次の変更（:152-157）で start-day / end-day / shortcuts が消える。対応: service worker 側で既存設定とマージし、フィールドを検証
- [ ] 💡 🐛 [S] **削除ボタンのホバー色が効かない** - `SnoozedList.tsx:69-77` の `hover:text-[${hex}]` は実行時に組み立てるため Tailwind が生成しない（vivid / heatmap）。対応: リテラルのクラス名か inline style
- [ ] 💡 🐛 [S] **ShortcutEditor が発火しないキーを受け付ける** - `ShortcutEditor.tsx:57-80` は `!@#$%^&*` とスペースを許すが、ポップアップ側（`useKeyboardNavigation.ts:115-127`）は記号を数字に戻して照合するため `!` は発火しない。スペースは Enter / Space の決定操作と衝突。対応: エディタ側で拒否
- [ ] 💡 🐛 [S] **Shift を離すとスコープが必ず「selected」に戻る** - `useKeyboardNavigation.ts:169-173`。Window を選んだ後に Shift を押して離すと黙って戻る。対応: Shift 前のスコープを覚えて復元
- [ ] 💡 🐛 [S] **仮想フォーカスと DOM フォーカスの不一致** - `useKeyboardNavigation.ts:96-105`。Tab で DOM フォーカスを A に移しても `focusedIndex` が B なら Enter で B がスヌーズされる。対応: roving tabindex で実フォーカスに一本化
- [ ] 💡 🐛 [S] **オプション画面の操作失敗がユーザーに見えない** - `Options.tsx:161-171, :188-196, :198-204`。全消去・削除・グループ復元・設定保存の失敗が `console.error` のみ。`Options.tsx:139` の `storage.removeSession` は await も catch も無い。対応: 各 catch で `toast.error`、`.catch` を追加
- [ ] 💡 🔧 [M] **storage 使用量が必要量の約 4 倍** - `snoozeLogic.ts:23, :176`。本体＋フルバックアップ 3 世代に加え favicon（data: URI のことが多い）も保存。新バックアップを書いてから古いものを削るため、上限付近でバックアップ書き込みが失敗する。対応: 先に古いバックアップを削る、data: favicon を保存しない（または `unlimitedStorage`）
- [ ] 💡 🔧 [S] **全消去がバックアップを更新せず、`SET_SNOOZED_TABS` は検証を通らない** - 全消去（`Options.tsx:200`）は `CLEAR_ALL_SNOOZED_TABS` を送り、ハンドラー（`messages.ts:210`）が共有の `setSnoozedTabs`（`snoozeLogic.ts:107-137`）で空データを書く。この経路はバックアップを更新しないので、後のリカバリーで消したタブが戻りうる。`SET_SNOOZED_TABS`（`messages.ts:177`）は同じヘルパーを検証なしで公開しており、UI からは使われていない。対応: 全消去は成功を返す前にバックアップも空にする（`saveStorageV2` の 2 秒 debounce 任せだと、その間のリカバリーで古いバックアップが選ばれる）。未使用の `SET_SNOOZED_TABS` は削除
- [ ] 💡 🔧 [S] **「Later today」と早朝判定の時刻計算** - `timeUtils.ts:39` は時計の 1 時間を足すため、夏時間が終わる日は実 2 時間になりうる。:55 の早朝判定は時だけ比較し、start-day 8:30 の 8:15 に「Tomorrow」が今日の 8:30 を飛ばす（SPEC 側も曖昧）。対応: `now + 3600000`、時分で比較、SPEC を明記
- [ ] 💡 ✨ [M] **アクセシビリティ** - アイコンだけのボタン（`Popup.tsx:339-362`、SnoozedList のゴミ箱、`Options.tsx:310` の検索クリア）に `aria-label` が無い。検索 Input と ShortcutEditor の入力に label が無い。グループ見出し（`SnoozedList.tsx:104-112`）はクリックできる div で、キーボードでグループ復元できない。ゴミ箱ボタンはキーボードフォーカス時も不可視（`focus-visible:opacity-100` を追加）。カレンダーのオーバーレイ（`Popup.tsx:413`）に focus trap と dialog role が無い
- [ ] 💡 🔧 [S] **キーボードフックの依存配列** - `useKeyboardNavigation.ts:182-196` が `isCalendarOpen` を deps に含まず、`displayItems` とハンドラーが毎 render 新しいことで偶然動いている（毎 render リスナーを張り直す）。対応: deps に追加し、memo 化するか ref 経由で最新値を読む
- [ ] 💡 🔧 [S] **オプション画面の細かい不整合** - `Options.tsx:231` のインポート確認文だけ日本語、:243 で `result.addedCount` が "undefined" と表示されうる。Inbox は `openOptionsPage`（既存タブを再利用）だが Settings は `tabs.create` で毎回新しいタブが開き、開いているページは後からの hash 変更を無視する（`Options.tsx:63-67`）
- [ ] 💡 🔧 [S] **dead code・古いコメントの削除** - 未使用の `createTabsInWindow` / `createTab`（`snoozeLogic.ts:771-788`）、ChromeApi の `tabs.update` / `alarms.clear` / `notifications.clear`（`alarms.get` はアラーム再作成で使う）、`Popup.tsx` の `date` state、非推奨の `substr`。`ChromeApi.ts:74` の「Firefox は session storage 非対応」と `timeUtils.ts:35-45` の「+3 hours」コメントは実態と不一致
- [ ] 💡 🧪 [M] **テストの穴** - 復元中の通知失敗、`popCheck` の同時実行、起動時のアラーム再作成、NaN の `popTime`、制限 URL を含む正しい V2 インポート、ポップアップの全失敗 / 部分失敗時の close、二重送信、修飾キー、設定ロード前のショートカット、カレンダーの過去日、`useUndoDelete` の sonner 一時停止とタブ close。URL のテストは固定文字列でなく manifest / ビルド配置と突き合わせる
