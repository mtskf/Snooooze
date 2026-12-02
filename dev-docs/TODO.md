# TODO

> [!IMPORTANT]
> **Priority順でソート。シンプルさ優先、過度な抽象化は避ける。**

> [!NOTE]
> 完了したタスクは `- [x]` にして [TODO-archive.md](TODO-archive.md) の「✅ Completed」先頭へ移す（このファイルには残さない）。/next-todo 経由の PR は merge 時に自動で移動される。無効・解決済みと判明した entry は取り消し線と理由を付けて同ファイルの「🗑 Resolved / Invalid」先頭へ移す。

**凡例**: 🚨 High | ⚠️ Medium | 💡 Low · ✨ Feature | 🔧 Refactor | 🐛 Bug | 🧪 Test · [S] Small | [M] Medium | [L] Large

---

## Active

(No active tasks)

## Backlog

> 2026-11-30 フルコードレビュー起票分。行番号は起票時点（±2 行）。「未検証」は実ブラウザで未確認のもの。

### 🚨 High

### ⚠️ Medium

- [ ] 🚧 ⚠️ 🐛 [S] **オプションタブを閉じると保留中の削除が実行されない** - `useUndoDelete.ts:53-66`。unmount 時の flush はページ unload では走らない。削除後 5 秒以内にタブを閉じると item が残る。対応: `pagehide` でも flush するか、即削除＋ Undo を再挿入として実装 (branch: fix/flush-undo-delete-on-tab-close)
  - #167 で一部解決: ページが hidden になった時（`visibilitychange`）に保留中の削除を確定する。別タブに移ってから閉じる経路は直った。残り: 表示中のタブを削除から 5 秒以内に直接閉じた時、teardown 中の `chrome.runtime.sendMessage` が service worker に届くかは未検証。Done when: 実 Chrome でこの経路を確認し、届かなければ対処する（E2E 必須）
- [ ] ⚠️ 🐛 [S] **修飾キー付きの入力でもスヌーズが発火する** - `useKeyboardNavigation.ts:46-166` が `ctrlKey` / `metaKey` / `altKey` を見ていない。`Alt+T` 等でスヌーズされる（未検証: Chrome がポップアップより先に横取りする組み合わせの範囲）。対応: 修飾キーがあれば早期 return
- [ ] ⚠️ 🐛 [S] **カレンダーで過去日を選べる** - `Popup.tsx:430-439`。過去日が無効化されておらず、`snooze()` も過去の `popTime` を拒否しない。昨日や、start-day を過ぎた今日を選ぶと次のアラームですぐ戻る。対応: `disabled={{ before: today }}`、今日かつ start-day 経過後は翌 start-day に寄せるか無効化

### 💡 Low

- [ ] 💡 🧪 [S] **Undo 削除の hidden flush を実 `<Toaster>` で pin**（#167 レビューの残り） - hidden 時の flush は sonner をモックしたテストだけで固定している。また `toast.dismiss` は `requestAnimationFrame` 待ちなので、復帰直後の 1 フレーム＋退場アニメの間、押しても効かない Undo が見える（`node_modules/sonner/dist/index.mjs:185`、推論）。Done when: 実 `<Toaster>` のテストで hidden flush を固定し、死んだ Undo の表示を許容するか消すかを決める
- [ ] 💡 🐛 [S] **SNOOZE 応答が返らないとポップアップが固まる**（#166 レビューの残り） - `Popup.tsx:315` の `sendMessage` にタイムアウトが無く、service worker が応答しないと in-flight フラグ（:251）が立ったままになり、ポップアップを開き直すまで入力を受け付けない。Done when: 応答が無い場合の扱いを決め、テストで固定する
- [ ] 💡 🧪 [S] **ポップアップの成功・失敗混在ケースのテスト**（#165 レビューの残り） - `Popup.test.tsx:289-304` には全件失敗・制限 URL のみ・一部成功の 3 件しかなく、`Popup.tsx:281` を「失敗 0 件の時だけ閉じる」に変えても通る。Done when: fulfilled と rejected が混ざると閉じることを pin するテストがある
- [ ] 💡 🔄 [S] **ポップアップのスヌーズ結果まわりの整理**（#165 レビューの残り） - `Popup.tsx:281` の `failures.length < snoozable.length` を `results.some(r => r.status === 'fulfilled')` に。`:286-293` のエラー文言の単数・複数がタブ数と合わず、再試行文言が重複。`:383` の `snoozeError` がスコープ切替後も残る。Done when: 判定が直接的な式になり、文言がタブ数に合い、スコープ切替でエラーが消える
- [ ] 💡 🔧 [S] **storageLock未適用の初期化経路** - `initStorage`, `recoverFromBackup` が `storageLock` を経由しない。`snoozeLogic.ts:401-404` の read→write の間にスヌーズが入ると上書きされ、閉じたタブが失われる（窓は小さい）。対応: read-modify-write を `storageLock` 内で実行
- [ ] 💡 🐛 [S] **`popTime` に NaN / Infinity が通る** - `messages.ts:86`、`snoozeLogic.ts:487` の `typeof popTime === 'number'`。start-day 設定が壊れていると `parseTimeString` が NaN を返し、タブは閉じるが schedule キーが `"NaN"` になり永久に復元されない。対応: `Number.isFinite` と設定の時刻文字列バリデーション
- [ ] 💡 🐛 [S] **インポート時に URL チェックを通らない経路** - `snoozeLogic.ts:259-263`。`isRestorableUrl` は構造が不正な時しか走らず、正しい V2 形式なら `chrome://` 等がそのまま保存され、復元失敗→再スケジュール→通知が 5 分ごとに続く。ブロックリスト（`constants.ts:76`）も `javascript:` `data:` `view-source:` `moz-extension:` を含まない。対応: インポートは常に sanitize し、allowlist（http / https / ftp）に変更
- [ ] 💡 🐛 [S] **手動グループ復元が自動復元と重複しうる** - `snoozeLogic.ts:796` の `restoreWindowGroup` が `isRestoring` とロックを見ない。`popCheck` と重なるとウィンドウが 2 つ開き、失敗時は部分的なウィンドウが残る（:816）。対応: 復元フラグを共有し、部分ウィンドウを閉じる
- [ ] 💡 🐛 [M] **タイムゾーン設定が一覧・カレンダー・表示ロジックに効いていない** - スヌーズ時刻は `settings.timezone` で計算するが、`selectors.ts:89` / `formatUtils.ts:26, :64` の日付グループと表示時刻、`Popup.tsx:221` の日付選択、`Popup.tsx:183-186` の This evening / This morning 判定はシステムのタイムゾーン。両者が違うと日付と時刻がずれる（SPEC は「All times use user's timezone」）。対応: 同じ zoned ヘルパーに統一
- [ ] 💡 🐛 [S] **削除失敗が成功として返る** - `snoozeLogic.ts:822-831, :835-852` が `.catch` でエラーを握りつぶし、書き込み失敗でも UI に成功を返す。対応: ロックは `storageLock = task.catch(() => {})` で保ちつつ task 自体を返す
- [ ] 💡 🐛 [S] **V2 キー消失時のバックアップと legacy の優先順位** - `snoooze_v2` が無い / null で legacy `snoozedTabs` がある時は legacy を移行する（main と同じ。`getStorageV2`）。残存リスク: バックアップにだけあって legacy に無いタブは、バックアップのローテーション（最大 3 回）で消えうる。V2 キーが外部から消された場合のみ起きる（`src` に V2 キーを空にする経路は無い）。Done when: バックアップと legacy のどちらを優先するか（または統合するか）を決め、決めた方針をテストで固定する
- [ ] 💡 🐛 [S] **quota 超過時の修復と、データを増やす書き込み** - 破損データの修復書き込み（`getStorageV2`）が quota で失敗すると、修復済みデータはメモリ上でだけ使われる。削除と復元後の cleanup は、保存されている items から直接消す fallback（`removeItemsAndSave`）で縮むので解消済み。残り: (1) 新しいスヌーズは、削除で再構築した schedule の分の空きができるまで拒否され、タブは開いたまま残る (2) 復元に失敗したタブの 5 分後の再スケジュールも同じ理由で失敗しうる (3) 起動時は `initStorage` 自身の書き込みが失敗するので、起動直後の `popCheck` が予約されない。次に届く `popCheck` alarm が再試行する（コードを読んだだけで、alarm 側の追いつきはテストしていない）。既知の穴: 修復を初めて保存したのが `importTabs` の場合、回復通知は出ない。Done when: データを増やす書き込みでも quota 超過時の挙動を決め、テストで固定する
- [ ] 💡 🐛 [S] **保存できない修復（quota）中の UI 応答** - 修復を保存できない時（whole-backup 修復で、保存済みの items が使えない場合）: 手動の group 復元は何も開かないのに成功を返す（`messages.ts`。main も同じ）。Options の一覧には未保存の修復結果が出るので、タイトルリンクで開けるが、削除は保存されずに残る。import（`importTabs`）が修復を初めて保存しても回復通知が出ない（一時的な書き込み失敗でも起きる）。Done when: 未保存の修復を UI に伝え、復元・削除の結果を正しく返し、import 経由の初回保存も通知されることをテストで確認する
- [ ] 💡 🐛 [S] **manifest に `minimum_chrome_version` が無い** - #161 で `structuredClone`（Chrome 98+、`snoozeLogic.ts:141` 付近）と `Object.hasOwn`（Chrome 93+）が `src` に入ったが、`public/manifest.json` に `minimum_chrome_version` が無い。古い Chrome では書き込みが確定した後で保存のたびに例外になる。対応: `"minimum_chrome_version": "98"` を追加（または両 API を使わない）。Done when: ビルド後の manifest に入り、E2E のビルドチェックが通る
- [ ] 💡 🐛 [S] **リカバリー修正（#161）のレビューで残った main との細かい差分** - 独立レビュー（2026-11-30、head 0835ecf）で非ブロッキングとされたもの。どれも外部からの破損か手編集のインポートでしか起きない: (1) バックアップ全体の段で厳しい検証を先に使うため、main が受け入れた新しいバックアップより古い厳密に正しいバックアップが選ばれうる（`snoozeLogic.ts:379-380`） (2) 小数・負の `popTime`（手編集のインポートのみ）を main は復元したが、修復時に捨てる（`validation.ts:31, :198`） (3) 現在の `items` が外部から一部消され schedule も壊れている時、main はバックアップ全体を戻したが、PR は現データだけを残す（TODO の規則どおり、記録として） (4) legacy もバックアップも無い保存値 `null` で「corruption でリセット」通知が出る（main は無通知） (5) main からの更新後の初回修復で、何も失っていなくても「Recovered N snoozed tabs.」が 1 回出る。対応: 件ごとに要否を判断し、必要なものだけ直す
- [ ] 💡 🐛 [S] **`setSettings` がマージせず全置換** - `snoozeLogic.ts:382`。`Options.tsx:86-90` で GET_SETTINGS が失敗すると `settings = {}` になり、次の変更（:152-157）で start-day / end-day / shortcuts が消える。対応: service worker 側で既存設定とマージし、フィールドを検証
- [ ] 💡 🐛 [S] **削除ボタンのホバー色が効かない** - `SnoozedList.tsx:69-77` の `hover:text-[${hex}]` は実行時に組み立てるため Tailwind が生成しない（vivid / heatmap）。対応: リテラルのクラス名か inline style
- [ ] 💡 🐛 [S] **ShortcutEditor が発火しないキーを受け付ける** - `ShortcutEditor.tsx:57-80` は `!@#$%^&*` とスペースを許すが、ポップアップ側（`useKeyboardNavigation.ts:115-127`）は記号を数字に戻して照合するため `!` は発火しない。スペースは Enter / Space の決定操作と衝突。対応: エディタ側で拒否
- [ ] 💡 🐛 [S] **Shift を離すとスコープが必ず「selected」に戻る** - `useKeyboardNavigation.ts:169-173`。Window を選んだ後に Shift を押して離すと黙って戻る。対応: Shift 前のスコープを覚えて復元
- [ ] 💡 🐛 [S] **仮想フォーカスと DOM フォーカスの不一致** - `useKeyboardNavigation.ts:96-105`。Tab で DOM フォーカスを A に移しても `focusedIndex` が B なら Enter で B がスヌーズされる。対応: roving tabindex で実フォーカスに一本化
- [ ] 💡 🐛 [S] **オプション画面の操作失敗がユーザーに見えない** - `Options.tsx:161-171, :188-196, :198-204`。全消去・削除・グループ復元・設定保存の失敗が `console.error` のみ。`Options.tsx:139` の `storage.removeSession` は await も catch も無い。対応: 各 catch で `toast.error`、`.catch` を追加
- [ ] 💡 ✨ [S] **オプション一覧の空表示・件数・検索キー** - 検索 0 件でも「No snoozed tabs.」と出る（`SnoozedList.tsx:80-84`、フィルタ済みデータが同じ prop に入る `Options.tsx:255-262`）。総数は計算済み（`Options.tsx:265-267`）だが見出しは「Snoozed Items」だけ（`Options.tsx:298`）。対応: 空表示を 2 種類に（未スヌーズ / 「"foo" に一致なし」＋ Clear）、見出しに件数（`Snoozed · 23`、絞り込み中は `4 of 23`）、日見出しにも件数、`/` で検索にフォーカス・Esc でクリア。`SnoozedList` は presentational のまま（ADR-006、空表示は node で渡す）。Done when: 検索 0 件と本当の 0 件で表示が分かれることをテストで pin
- [ ] 💡 🔧 [M] **storage 使用量が必要量の約 4 倍** - `snoozeLogic.ts:23, :176`。本体＋フルバックアップ 3 世代に加え favicon（data: URI のことが多い）も保存。新バックアップを書いてから古いものを削るため、上限付近でバックアップ書き込みが失敗する。対応: 先に古いバックアップを削る、data: favicon を保存しない（または `unlimitedStorage`）
- [ ] 💡 🔧 [S] **全消去がバックアップを更新せず、`SET_SNOOZED_TABS` は検証を通らない** - 全消去（`Options.tsx:200`）は `CLEAR_ALL_SNOOZED_TABS` を送り、ハンドラー（`messages.ts:210`）が共有の `setSnoozedTabs`（`snoozeLogic.ts:107-137`）で空データを書く。この経路はバックアップを更新しないので、後のリカバリーで消したタブが戻りうる。`SET_SNOOZED_TABS`（`messages.ts:177`）は同じヘルパーを検証なしで公開しており、UI からは使われていない。対応: 全消去は成功を返す前にバックアップも空にする（`saveStorageV2` の 2 秒 debounce 任せだと、その間のリカバリーで古いバックアップが選ばれる）。未使用の `SET_SNOOZED_TABS` は削除
- [ ] 💡 🔧 [S] **「Later today」と早朝判定の時刻計算** - `timeUtils.ts:39` は時計の 1 時間を足すため、夏時間が終わる日は実 2 時間になりうる。:55 の早朝判定は時だけ比較し、start-day 8:30 の 8:15 に「Tomorrow」が今日の 8:30 を飛ばす（SPEC 側も曖昧）。対応: `now + 3600000`、時分で比較、SPEC を明記
- [ ] 💡 ✨ [M] **アクセシビリティ** - アイコンだけのボタン（`Popup.tsx:339-362`、SnoozedList のゴミ箱、`Options.tsx:310` の検索クリア）に `aria-label` が無い。検索 Input と ShortcutEditor の入力に label が無い。グループ見出し（`SnoozedList.tsx:104-112`）はクリックできる div で、キーボードでグループ復元できない。ゴミ箱ボタンはキーボードフォーカス時も不可視（`focus-visible:opacity-100` を追加）。カレンダーのオーバーレイ（`Popup.tsx:413`）に focus trap と dialog role が無い
- [ ] 💡 ✨ [S] **ショートカットを読める・見つけられるようにする** - `Kbd` は 8px（`kbd.tsx:10`）、フッターは 9px（`Popup.tsx:449`）。`I`（一覧）と `,`（設定）はどこにも表示されず編集もできない（`constants.ts:10-11`、エディタは `SNOOZE_ACTIONS` だけを回す `ShortcutEditor.tsx:121`）のに、重複チェックは全件を見るので `"I" is already assigned to "snoozed-items"` と生の id で拒否される（`ShortcutEditor.tsx:67-71`）。対応: `Kbd` を 10–11px に、ヘッダーボタンに `title`（"Snoozed tabs (I)" / "Settings (,)"、アクセシビリティ TODO の `aria-label` と同時に）、エディタに「Popup」小見出しで 2 件を追加、フッターを `↑↓ move · ↵ snooze · esc close` に。Done when: 2 件がエディタで変更でき、重複メッセージがユーザーに見える名前を出す
- [ ] 💡 🔧 [S] **キーボードフックの依存配列** - `useKeyboardNavigation.ts:182-196` が `isCalendarOpen` を deps に含まず、`displayItems` とハンドラーが毎 render 新しいことで偶然動いている（毎 render リスナーを張り直す）。対応: deps に追加し、memo 化するか ref 経由で最新値を読む
- [ ] 💡 🔧 [M] **スヌーズ選択肢の定義を 1 つの表に統合** - 選択肢が 3 か所（`Popup.tsx:62-112`、`constants.ts:22-31` の `SNOOZE_ACTIONS`、`ShortcutEditor.tsx:25-34`）、配色の解決が 5 か所（`Popup.tsx:146-149, :400-406`、`ShortcutEditor.tsx:52-54`、`Options.tsx:356-365`、`SnoozedList.tsx:69-77`）に散っている。Pick Date は手書きの別行（`Popup.tsx:386-414`）で、hook に magic index（`useKeyboardNavigation.ts:52, :99-105`）と 14 個の props がある。対応: `constants.ts` に `SNOOZE_OPTIONS`（id, label, icon）と `getColorScheme(appearance)` を置き、Popup は表と settings から行を導出（`items` state をやめる）。Pick Date は同じ list の最後の行として `SnoozeItem` で描き、hook は `rows` と `onActivate(id, scope)` を受け取る。純粋なリファクタとして単独 PR。「キーボードフックの依存配列」と順に行う。Done when: 既存テストが振る舞いを pin したまま green、定義と配色解決がそれぞれ 1 か所
- [ ] 💡 ✨ [S] **ポップアップの各行に実際の復元時刻を出す** - 行はラベルとキーだけ（`SnoozeItem.tsx:29-37`）で、時刻はクリック後に計算される（`Popup.tsx:216-219`）。「Later today」は +1 時間（`timeUtils.ts:38-46`）、「Tomorrow」は `start-day` 前だと今日になる（`timeUtils.ts:52-59`）、Pick Date は常に `start-day` を使う（`Popup.tsx:224-225`）が、どれも画面に出ない。対応: 行の右側（キーの前）に控えめな時刻を出す（例 `Tue 8:00 AM`、Pick Date は `at 8:00 AM`）。`getTime` から純関数 `computeTime(name, settings, now)` を切り出し、settings 読み込み後に 7 件を一度に計算。表示はタイムゾーン設定を通した helper で行う（既存のタイムゾーン TODO と同じ種類のずれを増やさない）。`tabular-nums`。Done when: 各行に設定どおりの時刻が出て、クリック時の popTime と一致することをテストで pin
- [ ] 💡 🔧 [S] **オプション画面の細かい不整合** - `Options.tsx:231` のインポート確認文だけ日本語、:243 で `result.addedCount` が "undefined" と表示されうる。Inbox は `openOptionsPage`（既存タブを再利用）だが Settings は `tabs.create` で毎回新しいタブが開き、開いているページは後からの hash 変更を無視する（`Options.tsx:63-67`）
- [ ] 💡 ✨ [S] **オプションのネイティブ alert / confirm を toast と Dialog に統一** - `confirm`（`Options.tsx:199, :230`、`SnoozeActionSettings.tsx:30`）と `alert`（`Options.tsx:211, :216, :243-249`）が、同じページの sonner toast（`Options.tsx:494`）と混在。Delete All は件数を言わない。対応: 結果は toast、Delete All は件数入りの Dialog（「Delete all 23 snoozed tabs? This can't be undone.」）、インポート確認は merge なので結果 toast だけ（迷うなら Dialog）、ショートカットのリセットは Undo 付き toast。「オプション画面の操作失敗がユーザーに見えない」「オプション画面の細かい不整合」の後か同時に。Done when: options に `alert(` / `confirm(` が残らない
- [ ] 💡 🔧 [S] **dead code・古いコメントの削除** - 未使用の `createTabsInWindow` / `createTab`（`snoozeLogic.ts:771-788`）、ChromeApi の `tabs.update` / `alarms.clear` / `notifications.clear`（`alarms.get` はアラーム再作成で使う）、`Popup.tsx` の `date` state、非推奨の `substr`。`timeUtils.ts:35-45` の「+3 hours」コメントは実態と不一致
- [ ] 💡 🔧 [S] **ADR-001 と現行のウィンドウ単位表示の食い違いを解消** - `DECISIONS.md` の ADR-001 は options でのウィンドウまとめ表示を取り消したと書くが、コードは `groupId` でまとめている（`selectors.ts:104-139`、`SnoozedList.tsx:98-188`）。対応: 経緯を git log で確認し、ADR を現状に合わせて更新（または新 ADR で supersede）。Done when: DECISIONS.md とコードの記述が一致
- [ ] 💡 🧪 [M] **テストの穴** - 復元中の通知失敗、`popCheck` の同時実行、起動時のアラーム再作成、NaN の `popTime`、制限 URL を含む正しい V2 インポート、ポップアップの全失敗 / 部分失敗時の close、二重送信、修飾キー、設定ロード前のショートカット、カレンダーの過去日、`useUndoDelete` の sonner 一時停止とタブ close。URL のテストは固定文字列でなく manifest / ビルド配置と突き合わせる
- [ ] ⏸ 💡 ✨ [S] **スコープ切替にタブ数を出して小さくする**（見た目の方向性をユーザーが決めるまで保留） - 「Window」は 1 キーでウィンドウ全体を閉じるのに枚数が出ない（`ScopeSelector.tsx:48-73`、タブは snooze 時にだけ取得 `Popup.tsx:247-253`）。「Selected tabs」は 1 枚でもこの表示（`ScopeSelector.tsx:39`）。対応案: 開いた時に `tabs.query({ currentWindow: true })` 1 回で両方の数を出し、1 行の 2 分割コントロール（`This tab` / `3 selected tabs` | `Window · 12 tabs`）に。design.md に従い 2–3 案で方向を確認してから。実 `chrome.*` の highlight 挙動に依るので E2E（ブラウザ確認）が要る
- [ ] ⏸ 💡 ✨ [M] **スヌーズ一覧に「今開く」「ウィンドウを復元」を明示**（見た目の方向性をユーザーが決めるまで保留） - タイトルのクリックで開くと同時に削除され、toast は「deleted」（`SnoozedList.tsx:163-171`、`useUndoDelete.ts:98`）。グループ見出しのクリックでウィンドウ全体が復元されるが、手がかりは下線だけ（`SnoozedList.tsx:106-124`）、名前は全部「Window Group」。対応案: 行に Open now / Delete のボタン、見出しは本物の `Restore window` ボタンにしてクリック対象から外す、グループ名を内容から（`Window · 5 tabs — GitHub, Notion, +3`）。undo 系の TODO 2 件と `useUndoDelete` が重なるので順に
