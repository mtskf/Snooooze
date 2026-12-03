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

### 💡 Low

- [ ] 🚧 💡 🔒 [S] **インポートの確認に件数が出ず、期限切れの item は次のアラームで全部開く** - `src/options/Options.tsx:233-235` の確認文は中身に触れない（件数も、すぐ開く件数も出ない）。`importTabs`（`src/background/snoozeLogic.ts:264-347`）は件数の上限も `popTime` の下限も無く、過去の `popTime` の item は 1 分以内の `popCheck`（`snoozeLogic.ts:645-658`）でまとめて開く。成立条件: 他人から渡された JSON（`popTime: 0` の https URL を数千件）をユーザーが Import すると、任意のサイトが大量に開く。コードを読んで確認（実ブラウザでは未検証） (branch: fix/import-confirm-counts)
  - 対応: 確認に「N 件を追加、うち M 件はすぐ開きます」を出す。1 回のインポートの件数に上限を付ける（例 1,000 件。超えたら拒否して理由を出す）。既存 TODO「オプションのネイティブ alert / confirm を toast と Dialog に統一」は「インポート確認は結果 toast だけ」としているが、確認は残す（件数入りの Dialog にする）
  - Done when: 確認に件数とすぐ開く件数が出て、上限超えのインポートが保存前に拒否されることをテストで pin している
- [ ] 💡 🔒 [S] **オプション画面が favicon を各サイトから直接読み込む（「外部送信なし」と食い違う）** - `src/components/FaviconImage.tsx:13-22`、`:112-118` は保存した `favicon`（http / https の URL）をそのまま `<img src>` に入れる。使うのは `src/options/SnoozedList.tsx:122`、`:161` と `src/options/FailedTabsDialog.tsx:51`。オプション画面を開くたびに、スヌーズ中の各サイトの favicon ホストへリクエストが飛び、相手に IP と開いた時刻が伝わる。インポートした JSON なら favicon の URL を自由に決められるので、開いたことを知らせるビーコンにもなる。`http:` も許している。ストアの説明は "no tracking"（`docs/STORE_DESCRIPTION.txt:37`）で、プライバシーポリシーの TODO も「外部送信なし」と書く予定
  - 対応（どれかを選ぶ）: (a) そのまま残し、プライバシーポリシーに「一覧の表示時に favicon を各サイトから読み込む」と書く。`<img>` に `referrerPolicy="no-referrer"` を付け、`https:` だけにする (b) Chrome の `_favicon` API（`favicon` permission。権限の警告が増えるかは未検証）でブラウザのキャッシュから出す (c) リモートの favicon をやめてフォールバックのアイコンだけにする。おすすめは (a)（最小の変更で記述と実装が一致する）
  - Done when: 選んだ方針が実装され、プライバシーポリシーとストアの説明が実際の通信と一致している
  - E2E: ブラウザ確認が要る（オプション画面を開いた時の実際の通信を DevTools の Network で見る。(b) なら manifest も変わるのでビルドチェックも）
- [ ] 💡 🔒 [S] **使っていない `activeTab` permission** - `public/manifest.json:33`。`tabs` permission があるので URL / タイトル / favicon は読める。`chrome.scripting` や content script は無く（`src` を grep して確認）、`activeTab` が与えるものを使う箇所が無い。害は小さいが、ストア審査で「必要最小限」を説明する項目が 1 つ減る。対応: `activeTab` を削る。Done when: ビルド後の manifest から消え、実ブラウザでポップアップからのスヌーズ（選択タブ・ウィンドウ）が動くことを確認している（E2E のブラウザ確認が要る。権限を減らすだけなので更新時の再承認は出ない見込み。未検証）
- [ ] 💡 🔒 [S] **「全消去しても URL が残る」キー `snoozedTabs_legacy_backup`** - `src/background/snoozeLogic.ts:133` で V1 移行時に旧データを丸ごと `snoozedTabs_legacy_backup` に書くが、読む箇所も消す箇所も無い（`src` を grep して確認）。移行したユーザーの端末には、後でタブを削除・Delete All しても当時の URL とタイトルが残り続け、容量も使う。対応: 移行が保存できた後は残さない（または次の起動で消す）。既存 TODO「全消去がバックアップを更新せず…」と同じ PR で、Delete All がこのキーも消すようにする。Done when: 移行後と Delete All 後の `chrome.storage.local` に `snoozedTabs_legacy_backup` が無いことをテストで pin している
- [ ] 💡 🔒 [S] **CI workflow とリリース手順の固定が緩い** - (1) `.github/workflows/claude-code-review.yml:39` は `github.event.pull_request.number` を使うが、trigger は `issue_comment`（`:5`）なのでこの値は空になり、プロンプトが `…/pull/` で終わる（`github.event.issue.number` が正）。コードを読んで確認、実行結果は未検証 (2) action を tag で参照している（`actions/checkout@v4` の `claude-code-review.yml:28` と `claude.yml:29`、`anthropics/claude-code-action@v1` の `:34` と `claude.yml:35`）。plugin marketplace も branch の先頭（`claude-code-review.yml:37`）。tag が動くと `CLAUDE_CODE_OAUTH_TOKEN` と `id-token: write` を持つ job で別のコードが走る (3) `claude.yml:4-14` は issue の作成やコメントでも動く。`@claude` を書けるのは誰でもなので、起動できる人を write 権限に絞るのは action の既定動作に頼っている（未検証。action の README で確かめる） (4) リリース手順（`README.md:105`）が `pnpm run build` だけで、lockfile どおりの依存で作る保証が無い
  - 対応: PR 番号の式を直す。action を commit SHA で固定する（コメントに tag を書く）。(3) は README で既定を確かめ、違えば `if:` に `author_association` の条件を足す。リリース手順に `pnpm install --frozen-lockfile` を足し、`package.json` に `packageManager` を書く
  - Done when: workflow が SHA 固定になり、PR コメントからのレビューが PR 番号付きで動くことを 1 回確認し、README のリリース手順が frozen install から始まっている
- [ ] 💡 🧪 [S] **#177（手動のグループ復元と popCheck の直列化）を実ブラウザで確認** - #177 は「使う `chrome.windows.create` / `remove` は自動復元と同じ」としてブラウザ確認を省いたが、手動復元と 1 分ごとの alarm の競合、タブが欠けたウィンドウを閉じる経路は実際の windows / alarms の挙動に依る。対応: テンポラリのビルドを読み込み、期限の来たグループを alarm の直前にオプション画面から手動復元して、ウィンドウが 1 つだけ開くこと、開けない URL を混ぜたグループで中途半端なウィンドウが残らずグループがスヌーズのまま残ることを見る（#181 の CDP 手順を流用できる）。Done when: 結果を TODO の完了記録か PR に残している。コードの変更が要ると分かったら別 entry にする

- [ ] 💡 🔧 [S] **production で使っていない `recoverFromBackup` を削る** - `src/background/snoozeLogic.ts:412-417`。`storageLock` を取らずに `snoooze_v2` を read→write する export だが、呼ぶのはテストだけ（`snoozeLogic.safety.test.ts:140-164`、`:1118-1192`）。同じ修復は `getStorageV2`（`:91`、`:107`）がロック下で行う。`initStorage` のロック漏れは #161 で修正済み（`:435-449`）。将来ここを呼ぶコードが入ると、スヌーズを上書きする競合が戻る
  - 対応: `recoverFromBackup` を削除し、そのテストは `getSnoozedTabsV2` / `initStorage` 経由の修復に書き換える（`chooseRecoveredData` の選択規則のカバレッジは保つ）
  - Done when: `src` に `recoverFromBackup` が無く、修復の選択規則（現データ優先・バックアップからの借用・whole-backup の 2 段）のテストが公開経路で通っている
- [ ] 💡 🐛 [S] **保存できない修復（quota）中の UI 応答** - 修復を保存できない時（whole-backup 修復で、保存済みの items が使えない場合）: 手動の group 復元は何も開かないのに成功を返す（`messages.ts`。main も同じ）。Options の一覧には未保存の修復結果が出るので、タイトルリンクで開けるが、削除は保存されずに残る。import（`importTabs`）が修復を初めて保存しても回復通知が出ない（一時的な書き込み失敗でも起きる）。Done when: 未保存の修復を UI に伝え、復元・削除の結果を正しく返し、import 経由の初回保存も通知されることをテストで確認する
  - E2E: ブラウザ確認が要る（実際の quota 超過で起きる挙動。#181 の CDP 手順を流用できる）
- [ ] 💡 🐛 [S] **manifest に `minimum_chrome_version` が無い** - #161 で `structuredClone`（Chrome 98+、`snoozeLogic.ts:141` 付近）と `Object.hasOwn`（Chrome 93+）が `src` に入ったが、`public/manifest.json` に `minimum_chrome_version` が無い。古い Chrome では書き込みが確定した後で保存のたびに例外になる。対応: `"minimum_chrome_version": "98"` を追加（または両 API を使わない）。Done when: ビルド後の manifest に入り、E2E のビルドチェックが通る
- [ ] 💡 🐛 [S] **リカバリー修正（#161）のレビューで残った main との細かい差分** - 独立レビュー（2026-11-30、head 0835ecf）で非ブロッキングとされたもの。どれも外部からの破損か手編集のインポートでしか起きない: (1) バックアップ全体の段で厳しい検証を先に使うため、main が受け入れた新しいバックアップより古い厳密に正しいバックアップが選ばれうる（`snoozeLogic.ts:379-380`） (2) 小数・負の `popTime`（手編集のインポートのみ）を main は復元したが、修復時に捨てる（`validation.ts:31, :198`） (3) 現在の `items` が外部から一部消され schedule も壊れている時、main はバックアップ全体を戻したが、PR は現データだけを残す（TODO の規則どおり、記録として） (4) legacy もバックアップも無い保存値 `null` で「corruption でリセット」通知が出る（main は無通知） (5) main からの更新後の初回修復で、何も失っていなくても「Recovered N snoozed tabs.」が 1 回出る。対応: 件ごとに要否を判断し、必要なものだけ直す
- [ ] 💡 🐛 [S] **`setSettings` がマージせず全置換** - `snoozeLogic.ts:382`。`Options.tsx:86-90` で GET_SETTINGS が失敗すると `settings = {}` になり、次の変更（:152-157）で start-day / end-day / shortcuts が消える。対応: service worker 側で既存設定とマージし、フィールドを検証
- [ ] 💡 🐛 [S] **削除ボタンのホバー色が効かない** - `SnoozedList.tsx:69-77` の `hover:text-[${hex}]` は実行時に組み立てるため Tailwind が生成しない（vivid / heatmap）。対応: リテラルのクラス名か inline style
  - E2E: ビルドチェックが要る（ビルド後の CSS にクラスが入っていること。unit test では Tailwind の生成を見られない）
- [ ] 💡 🐛 [S] **ShortcutEditor が発火しないキーを受け付ける** - `ShortcutEditor.tsx:57-80` は `!@#$%^&*` とスペースを許すが、ポップアップ側（`useKeyboardNavigation.ts:115-127`）は記号を数字に戻して照合するため `!` は発火しない。スペースは Enter / Space の決定操作と衝突。対応: エディタ側で拒否。あわせて、Shift+数字が記号で届く時の対応表（`useKeyboardNavigation.ts:122-134`、テストが一度も通らない。2026-12-03 のカバレッジレビュー）を、エディタが許すキーで window スヌーズが効くことのテストで pin する
- [ ] 💡 🐛 [S] **Shift を離すとスコープが必ず「selected」に戻る** - `useKeyboardNavigation.ts:169-173`。Window を選んだ後に Shift を押して離すと黙って戻る。対応: Shift 前のスコープを覚えて復元
- [ ] 💡 🐛 [S] **仮想フォーカスと DOM フォーカスの不一致** - `useKeyboardNavigation.ts:96-105`。Tab で DOM フォーカスを A に移しても `focusedIndex` が B なら Enter で B がスヌーズされる。対応: roving tabindex で実フォーカスに一本化
- [ ] 💡 🐛 [S] **オプション画面の操作失敗がユーザーに見えない** - `Options.tsx:161-171, :188-196, :198-204`。全消去・削除・グループ復元・設定保存の失敗が `console.error` のみ。`Options.tsx:139` の `storage.removeSession` は await も catch も無い。対応: 各 catch で `toast.error`、`.catch` を追加
- [ ] 💡 ✨ [S] **オプション一覧の空表示・件数・検索キー** - 検索 0 件でも「No snoozed tabs.」と出る（`SnoozedList.tsx:80-84`、フィルタ済みデータが同じ prop に入る `Options.tsx:255-262`）。総数は計算済み（`Options.tsx:265-267`）だが見出しは「Snoozed Items」だけ（`Options.tsx:298`）。対応: 空表示を 2 種類に（未スヌーズ / 「"foo" に一致なし」＋ Clear）、見出しに件数（`Snoozed · 23`、絞り込み中は `4 of 23`）、日見出しにも件数、`/` で検索にフォーカス・Esc でクリア。`SnoozedList` は presentational のまま（ADR-006、空表示は node で渡す）。Done when: 検索 0 件と本当の 0 件で表示が分かれることをテストで pin
- [ ] 💡 🔧 [M] **storage 使用量が必要量の約 4 倍** - `snoozeLogic.ts:23, :176`。本体＋フルバックアップ 3 世代に加え favicon（data: URI のことが多い）も保存。新バックアップを書いてから古いものを削るため、上限付近でバックアップ書き込みが失敗する。対応: 先に古いバックアップを削る、data: favicon を保存しない（または `unlimitedStorage`）
  - E2E: ブラウザ確認が要る（実際の quota 付近での書き込み。`unlimitedStorage` を選ぶなら manifest のビルドチェックも）
- [ ] 💡 🔧 [S] **全消去がバックアップを更新しない** - 全消去（`Options.tsx:200`）は `CLEAR_ALL_SNOOZED_TABS` を送り、ハンドラー（`messages.ts:210`）が共有の `setSnoozedTabs`（`snoozeLogic.ts:107-137`）で空データを書く。この経路はバックアップを更新しないので、後のリカバリーで消したタブが戻りうる。対応: 全消去は成功を返す前にバックアップも空にする（`saveStorageV2` の 2 秒 debounce 任せだと、その間のリカバリーで古いバックアップが選ばれる）。`CLEAR_ALL` の配線（`messages.ts:213-234` の一部）はテストが通らないので（2026-12-03 のカバレッジレビュー）、直す時に「全消去の後はバックアップからも戻らない」ことをテストで pin する
- [ ] 💡 🔧 [S] **「Later today」と早朝判定の時刻計算** - `timeUtils.ts:39` は時計の 1 時間を足すため、夏時間が終わる日は実 2 時間になりうる。:55 の早朝判定は時だけ比較し、start-day 8:30 の 8:15 に「Tomorrow」が今日の 8:30 を飛ばす（SPEC 側も曖昧）。対応: `now + 3600000`、時分で比較、SPEC を明記
- [ ] 💡 ✨ [M] **アクセシビリティ** - アイコンだけのボタン（`Popup.tsx:339-362`、SnoozedList のゴミ箱、`Options.tsx:310` の検索クリア）に `aria-label` が無い。検索 Input と ShortcutEditor の入力に label が無い。グループ見出し（`SnoozedList.tsx:104-112`）はクリックできる div で、キーボードでグループ復元できない。ゴミ箱ボタンはキーボードフォーカス時も不可視（`focus-visible:opacity-100` を追加）。カレンダーのオーバーレイ（`Popup.tsx:413`）に focus trap と dialog role が無い
- [ ] 💡 ✨ [S] **ショートカットを読める・見つけられるようにする** - `Kbd` は 8px（`kbd.tsx:10`）、フッターは 9px（`Popup.tsx:449`）。`I`（一覧）と `,`（設定）はどこにも表示されず編集もできない（`constants.ts:10-11`、エディタは `SNOOZE_ACTIONS` だけを回す `ShortcutEditor.tsx:121`）のに、重複チェックは全件を見るので `"I" is already assigned to "snoozed-items"` と生の id で拒否される（`ShortcutEditor.tsx:67-71`）。対応: `Kbd` を 10–11px に、ヘッダーボタンに `title`（"Snoozed tabs (I)" / "Settings (,)"、アクセシビリティ TODO の `aria-label` と同時に）、エディタに「Popup」小見出しで 2 件を追加、フッターを `↑↓ move · ↵ snooze · esc close` に。Done when: 2 件がエディタで変更でき、重複メッセージがユーザーに見える名前を出す
- [ ] 💡 🔧 [S] **キーボードフックの依存配列** - `useKeyboardNavigation.ts:182-196` が `isCalendarOpen` を deps に含まず、`displayItems` とハンドラーが毎 render 新しいことで偶然動いている（毎 render リスナーを張り直す）。対応: deps に追加し、memo 化するか ref 経由で最新値を読む
- [ ] 💡 🔧 [M] **スヌーズ選択肢の定義を 1 つの表に統合** - 選択肢が 3 か所（`Popup.tsx:62-112`、`constants.ts:22-31` の `SNOOZE_ACTIONS`、`ShortcutEditor.tsx:25-34`）、配色の解決が 5 か所（`Popup.tsx:146-149, :400-406`、`ShortcutEditor.tsx:52-54`、`Options.tsx:356-365`、`SnoozedList.tsx:69-77`）に散っている。Pick Date は手書きの別行（`Popup.tsx:386-414`）で、hook に magic index（`useKeyboardNavigation.ts:52, :99-105`）と 14 個の props がある。対応: `constants.ts` に `SNOOZE_OPTIONS`（id, label, icon）と `getColorScheme(appearance)` を置き、Popup は表と settings から行を導出（`items` state をやめる）。Pick Date は同じ list の最後の行として `SnoozeItem` で描き、hook は `rows` と `onActivate(id, scope)` を受け取る。純粋なリファクタとして単独 PR。「キーボードフックの依存配列」と順に行う。Done when: 既存テストが振る舞いを pin したまま green、定義と配色解決がそれぞれ 1 か所
- [ ] 💡 ✨ [S] **ポップアップの各行に実際の復元時刻を出す** - 行はラベルとキーだけ（`SnoozeItem.tsx:29-37`）で、時刻はクリック後に計算される（`Popup.tsx:216-219`）。「Later today」は +1 時間（`timeUtils.ts:38-46`）、「Tomorrow」は `start-day` 前だと今日になる（`timeUtils.ts:52-59`）、Pick Date は常に `start-day` を使う（`Popup.tsx:224-225`）が、どれも画面に出ない。対応: 行の右側（キーの前）に控えめな時刻を出す（例 `Tue 8:00 AM`、Pick Date は `at 8:00 AM`）。`getTime` から純関数 `computeTime(name, settings, now)` を切り出し、settings 読み込み後に 7 件を一度に計算。表示はタイムゾーン設定を通した helper で行う（既存のタイムゾーン TODO と同じ種類のずれを増やさない）。`tabular-nums`。Done when: 各行に設定どおりの時刻が出て、クリック時の popTime と一致することをテストで pin
- [ ] 💡 🔧 [S] **オプション画面の細かい不整合** - `Options.tsx:231` のインポート確認文だけ日本語、:243 で `result.addedCount` が "undefined" と表示されうる。Inbox は `openOptionsPage`（既存タブを再利用）だが Settings は `tabs.create` で毎回新しいタブが開き、開いているページは後からの hash 変更を無視する（`Options.tsx:63-67`）
  - E2E: タブの再利用と hash の扱いを直すならブラウザ確認が要る（`openOptionsPage` / `tabs.create` の実挙動。文言と `addedCount` だけなら不要）
- [ ] 💡 ✨ [S] **オプションのネイティブ alert / confirm を toast と Dialog に統一** - `confirm`（`Options.tsx:199, :230`、`SnoozeActionSettings.tsx:30`）と `alert`（`Options.tsx:211, :216, :243-249`）が、同じページの sonner toast（`Options.tsx:494`）と混在。Delete All は件数を言わない。対応: 結果は toast、Delete All は件数入りの Dialog（「Delete all 23 snoozed tabs? This can't be undone.」）、インポート確認は件数（追加数・すぐ開く数）入りの Dialog にする（確認自体は残す）、ショートカットのリセットは Undo 付き toast。「オプション画面の操作失敗がユーザーに見えない」「オプション画面の細かい不整合」の後か同時に。Done when: options に `alert(` / `confirm(` が残らない
- [ ] 💡 🔧 [S] **dead code・古いコメントの削除** - 未使用の `createTabsInWindow` / `createTab`（`snoozeLogic.ts:771-788`）、ChromeApi の `tabs.update` / `alarms.clear` / `notifications.clear`（`alarms.get` はアラーム再作成で使う）、`Popup.tsx` の `date` state、非推奨の `substr`。`timeUtils.ts:35-45` の「+3 hours」コメントは実態と不一致
- [ ] 💡 🔧 [S] **ADR-001 と現行のウィンドウ単位表示の食い違いを解消** - `DECISIONS.md` の ADR-001 は options でのウィンドウまとめ表示を取り消したと書くが、コードは `groupId` でまとめている（`selectors.ts:104-139`、`SnoozedList.tsx:98-188`）。対応: 経緯を git log で確認し、ADR を現状に合わせて更新（または新 ADR で supersede）。Done when: DECISIONS.md とコードの記述が一致
- [ ] 💡 🧪 [M] **テストの穴（2026-12-03 のカバレッジレビュー）** - `vitest --coverage` は Lines 91.6% / Branch 88.1%。数字は目安で、下は SPEC / ARCHITECTURE の契約なのにどのテストも通らない経路だけ。どれも unit で足りる。旧版の項目（通知失敗、アラーム再作成、NaN、制限 URL、ポップアップの close、二重送信、修飾キー、設定ロード前、カレンダーの過去日、undo、manifest との突き合わせ）はテスト済みなので外した。`popCheck` 同士の同時実行も、スキップの仕組みは `popCheck skips while a manual group restore is opening its window` で pin 済みなので外した
  - (1) バックアップの 3 世代ローテーション: `snoozeLogic.ts:219-233` の並べ替えと古い分の削除が一度も走らない（既存テストはバックアップ 0〜1 件から書く）。向きが逆になると新しい方が消えても気づけない。テスト: 3 件置いて 2 秒以内に 2 回書き、2 秒進めると、1 件増えて最新 3 件だけが残る。「storage 使用量が必要量の約 4 倍」でここを変えるなら、その前に pin する
  - (2) 容量警告のヒステリシスと 24 時間のクールダウン（SPEC Storage Warning）: `snoozeLogic.ts:40-60`。テストは 8MB 超の 1 件だけ。it.each で 3 件: active のまま 7.5MB → 変化なし・通知なし、active で 6MB → `sizeWarningActive: false`、8MB 超で前回通知が 1 時間前 → active になるが通知なし
  - (3) service worker の `onMessage`: `serviceWorker.ts:66-100` が丸ごと未通過（mock は `addListener: vi.fn()` だけ）。登録された listener が `true` を返すこと、handler が throw した時に `sendResponse({ error })` が呼ばれることを pin する
  - (4) 削除とグループ復元のメッセージ配線: `messages.ts:213-234` の `REMOVE_SNOOZED_TAB` / `REMOVE_WINDOW_GROUP` / `RESTORE_WINDOW_GROUP` と、必須フィールドの検証（`:94-97`、`:106-109`）。it.each で `dispatchMessage` から正しい service に正しい引数で届くことを見る。あわせて Options のグループ見出しのクリックで `RESTORE_WINDOW_GROUP` が groupId 付きで送られ、一覧を取り直すこと（`Options.tsx:191-199`）。Clear All は「全消去がバックアップを更新せず…」の entry で pin する
  - (5) Shift+P は window スコープで日付選択を開く（SPEC Keyboard）: `useKeyboardNavigation.ts:143` の window 側が 0 回。`p` + Shift → Shift を離した後も calendar のスコープが `window` のまま、を pin する（「Shift を離すとスコープが必ず selected に戻る」と同じ hook なので、順番に注意）
  - Done when: 上の 5 つがそれぞれ、直す前のコード（または該当行を壊したコード）で赤くなることを確かめたテストで pin されている。同じ経路の重複ケースは足さない
- [ ] 💡 📦 [M] **ビルド・テスト系の major を上げる（vite 8 / vitest 5）** - 2026-12-03 の `pnpm outdated`: vite 7 → 8、vitest 4 → 5（`@vitest/coverage-v8` も 5）、`@vitejs/plugin-react` 4 → 6、jsdom 27 → 31、`@testing-library/jest-dom` 6 → 8。`@types/node` は最新の 26 でなく、手元の Node 24 に合わせて 24 にする。各 major の移行ガイドを読み、設定（`vite.config.*`、vitest の設定）と破壊的変更に当たる箇所だけ直す。「Dependabot alert をまとめて解消する」entry の後に行う
  - Done when: `npm test` と `npm run typecheck` が通り、テスト数が移行前から減っていない。build config に触れるので E2E のビルドチェックが通り、テンポラリのビルドを読み込んだ実ブラウザで、ポップアップからのスヌーズと復元が動く
- [ ] 💡 📦 [M] **React 19 に上げる** - react / react-dom 18 → 19、`@types/react` / `@types/react-dom` 19、react-day-picker 8 → 10（`package.json:28`。カレンダーは #178 で `today` prop を使っている。v9 で API が大きく変わったので shadcn の calendar wrapper も書き直しになる見込み）、lucide-react 0.330 → 1.x（`:26`。アイコン名が変わっていないか確かめる）。radix は React 19 に対応した版にする。ビルド・テスト系の major の後に行う
  - Done when: テストと typecheck が通り、実ブラウザでポップアップ（Pick Date のカレンダーを含む）とオプション画面が今と同じに見えて動く
- [ ] 💡 📦 [M] **Tailwind 4 に上げる** - tailwindcss 3 → 4、tailwind-merge 2 → 3（Tailwind 4 用）。v4 は設定を CSS に書く形になり、`tailwind.config.cjs` / `postcss.config.cjs` の扱いと shadcn のトークンが変わる。公式の upgrade tool と移行ガイドに従う。React 19 の後に行う
  - Done when: ビルド後の CSS で使っているクラスが生成されていること（ビルドチェック）、ポップアップとオプション画面を 3 種類の配色（appearance の default / vivid / heatmap、`src/types.ts:62`）で見比べて崩れが無いことを実ブラウザで確認している
- [ ] ⏸ 💡 ✨ [S] **スコープ切替にタブ数を出して小さくする**（見た目の方向性をユーザーが決めるまで保留） - 「Window」は 1 キーでウィンドウ全体を閉じるのに枚数が出ない（`ScopeSelector.tsx:48-73`、タブは snooze 時にだけ取得 `Popup.tsx:247-253`）。「Selected tabs」は 1 枚でもこの表示（`ScopeSelector.tsx:39`）。対応案: 開いた時に `tabs.query({ currentWindow: true })` 1 回で両方の数を出し、1 行の 2 分割コントロール（`This tab` / `3 selected tabs` | `Window · 12 tabs`）に。design.md に従い 2–3 案で方向を確認してから。実 `chrome.*` の highlight 挙動に依るので E2E（ブラウザ確認）が要る
- [ ] ⏸ 💡 ✨ [M] **スヌーズ一覧に「今開く」「ウィンドウを復元」を明示**（見た目の方向性をユーザーが決めるまで保留） - タイトルのクリックで開くと同時に削除され、toast は「deleted」（`SnoozedList.tsx:163-171`、`useUndoDelete.ts:98`）。グループ見出しのクリックでウィンドウ全体が復元されるが、手がかりは下線だけ（`SnoozedList.tsx:106-124`）、名前は全部「Window Group」。対応案: 行に Open now / Delete のボタン、見出しは本物の `Restore window` ボタンにしてクリック対象から外す、グループ名を内容から（`Window · 5 tabs — GitHub, Notion, +3`）。undo 系の TODO 2 件と `useUndoDelete` が重なるので順に
