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

- [ ] 🚨 🔧 [M] **GitHub Pages の事実修正・プライバシーポリシー・掃除**（2026-12-03 サイトレビューの 1 本目。見た目の作り直しは次の entry で行うので、ここではレイアウトと配色を変えない） - 対象は `docs/index.html`、`docs/landing.css`、`docs/assets/`、`docs/STORE_DESCRIPTION.txt`。行番号は起票時点
  - プライバシーポリシー: `docs/privacy.html` を追加し、フッターからリンクする。内容は実装と `public/manifest.json` から確認して書く（保存するもの = タブの URL / タイトル / favicon、保存先 = `chrome.storage.local`、外部送信なし、各 permission の用途、連絡先）。Chrome Web Store ダッシュボードへの URL 登録はこの entry に含めない（外向きの操作。別に go を取る）
  - 事実修正: "feels like native macOS"（`index.html:180`、`:297`）を削る。ショートカットが `Cmd + .` だけの箇所（`:224`、`:244`、`:305`、`:308`、`:333`）に Windows / Linux の `Ctrl + .` を併記する。コピーライトは静的 HTML と JS の上書き（`:285`、`:315`、`:340`）で表記が違うので "© 2026 Mitsuki Fukunaga" に揃える。効いていない Tailwind クラス（`:276`）を削るか CSS に書く。ストア URL の 2 形式（`:183` と `:46`、`:120`）を slug ありに揃える。`STORE_DESCRIPTION.txt:43-49` のショートカット一覧に W（In a Week）/ M（In a Month）を足す（`README.md:65-66`、`dev-docs/SPEC.md:42-43` が正）
  - 掃除: JSON-LD は SoftwareApplication だけ残し、FAQPage / HowTo / WebPage(speakable) を削る（`:55-154`）。`meta keywords`（`:8`）と、参照されていない `docs/assets/twitter.png` を削る。Product Hunt バッジ（`:283`、唯一の第三者リクエスト）はテキストリンクにするか外す
  - アクセシビリティとモバイル: 見出し順（h1 → h3 → h2、`:207`、`:240`）を直す。`.footer-links` に `flex-wrap`（`landing.css:345-350`）。画像に `width` / `height` と中身を説明する alt（`:176`、`:236`）。フッターの文字サイズ（`landing.css:340-343`）。`prefers-reduced-motion`（`landing.css:25`、`:98`）
  - 文章: 新しく書く・書き直す文（プライバシーポリシー、直したコピー、英語も日本語も）は `/humanize` skill を通し、AI っぽい言い回しを抜く（ユーザー指示 2026-12-03）
  - Done when: 上の各項目が反映され、リンク先のローカルパスがすべて実在し、400px 幅で横スクロールが出ないことを確認している（実ブラウザで見られない場合は PR に未検証と書く）
- [ ] 🚨 ✨ [M] **GitHub Pages の構成とビジュアルの組み直し**（2026-12-03 サイトレビューの 2 本目。ユーザーが案 A「Night desk」を選択、フォントは現行のまま） - ヒーローを 2 カラムにしてポップアップ画像を first view に出し、h1 の直下に「何をするか」を 1 文で書く（`index.html:175-181`、`:236`、`landing.css:112-126`）。均等な 3 カード（`:203-225`）をやめ、入れる理由（ローカル保存でアカウント不要、無料で OSS、Chrome を閉じていても戻る、Shift でウィンドウごと、一覧と Undo）を本文に出す。日本語版を `docs/ja/index.html` に静的に分けて `hreflang` と日本語の OGP を付け、JS の文言差し替えと `position: fixed` の切替（`:158-166`、`:345-380`、`landing.css:379-384`）をやめる。素の HTML + CSS、ビルドなし、依存なしは変えない。サイトの文章（英語も日本語も）は `/humanize` skill を通す（ユーザー指示 2026-12-03）。Done when: 選ばれた案どおりに組み直され、実ブラウザでモバイル幅と OGP カードを確認している
  - デザイン（案 A）: 配色は背景 `#090C11`、面 `#0E1420`、罫線 `#232A36`、本文 `#EEF1F5`、補助文字 `#98A2B3`、アクセントはロゴの cyan `#00DEFF` 1 色（CTA は cyan 地に `#020B0D` の文字）、リンク `#6CB0F5`。黄色（`landing.css:9`）と h1 のグラデーション文字（`:51-58`）はやめる。shadcn のトークン 22 個（`:2-22`）は使う 7 色ほどに絞り、意味のある名前にする
  - フォント: 現行の `font-family`（`landing.css:29`）をそのまま使う。Web フォントは足さない（ユーザー指示。プレビューの Bricolage Grotesque は採用しない）
  - レイアウト: 上端に小さいワードマークと言語リンク（EN / 日本語）だけのバー。500px のロゴとバージョンバッジはやめ、バージョンはフッターに小さく。ヒーローは左揃えの 2 カラム（コピー 7 : 画像 5、モバイルはコピー → CTA → 画像）。スクリーンショットは実寸 351px 幅、角丸と 1px の枠、cyan を帯びた影、上に CSS だけのツールバー風の帯。入れる理由は枠なしの 2 カラムの項目リスト（細い罫線で区切る）。使い方は 3 ステップとキー一覧（L / E / T / S / N / W / M / P、Shift でウィンドウ。キーは実装と SPEC で確認する）。セクションは罫線でなく余白と面の色の差で区切り、余白は一律 4rem をやめて節ごとに変える
  - コピー: h1 は "Close a tab now. It reopens when you say."、説明は "Snooooze is a Chrome extension. Snooze a tab and it closes, then reopens at the time you chose, such as tomorrow morning or next Monday." を基準にする。日本語版も同じ内容で書き、どちらも `/humanize` を通す
  - 参考: プレビューの HTML（案 A は `.dir-a` の部分。一時ファイルなので無ければこの entry の記述に従う） `/private/tmp/claude-501/-Users-m-Dev-Chrome-extensions-Snooooze/ade8607d-2249-4bc0-bcc1-07783bfacbe8/scratchpad/pages-preview/index.html`
  - 1 本目（事実修正・プライバシーポリシー・掃除）の merge 後に着手する。`docs/privacy.html` があればフッターからリンクし、同じ配色に揃える

### ⚠️ Medium

### 💡 Low

- [ ] 💡 🔧 [S] **storageLock未適用の初期化経路** - `initStorage`, `recoverFromBackup` が `storageLock` を経由しない。`snoozeLogic.ts:401-404` の read→write の間にスヌーズが入ると上書きされ、閉じたタブが失われる（窓は小さい）。対応: read-modify-write を `storageLock` 内で実行
- [ ] 🚧 💡 🐛 [S] **quota 超過時の修復と、データを増やす書き込み** - 破損データの修復書き込み（`getStorageV2`）が quota で失敗すると、修復済みデータはメモリ上でだけ使われる。削除と復元後の cleanup は、保存されている items から直接消す fallback（`removeItemsAndSave`）で縮むので解消済み。残り: (1) 新しいスヌーズは、削除で再構築した schedule の分の空きができるまで拒否され、タブは開いたまま残る (2) 復元に失敗したタブの 5 分後の再スケジュールも同じ理由で失敗しうる (3) 起動時は `initStorage` 自身の書き込みが失敗するので、起動直後の `popCheck` が予約されない。次に届く `popCheck` alarm が再試行する（コードを読んだだけで、alarm 側の追いつきはテストしていない）。既知の穴: 修復を初めて保存したのが `importTabs` の場合、回復通知は出ない。Done when: データを増やす書き込みでも quota 超過時の挙動を決め、テストで固定する (branch: fix/quota-growing-writes)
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
