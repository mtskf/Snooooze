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

- [ ] 🚧 ⚠️ 🎨 [S] **ストアの概要（manifest の `description`）とホームページ URL を直す** - ストアの検索結果とタイトル下に出る 1 行は `public/manifest.json:7` の `description`「Snooze tabs for later.」で、22 字しかなく中身が無い（上限は 132 字）。Fable の案: 「Close a tab now and it reopens at the time you choose. Stored on your computer, no account.」（91 字）。`homepage_url`（:49）は GitHub を指すが、ほかのどこでもサイト `https://mtskf.github.io/Snooooze/` を案内している。概要はパッケージの一部なので、ダッシュボードでは変えられず、次のバージョンのアップロードで反映される。対応: 概要をサイトの言い方に揃え（`docs/index.html` の JSON-LD の description とも同じ文にする）、`homepage_url` をサイトに向ける。文面は `/humanize` skill に通してから確定する。Done when: ビルド後の manifest に新しい概要と URL が入り、E2E のビルドチェックが通り、`/humanize` を通した文面が PR に入っている (branch: feat/fix-store-summary-and-homepage)
- [ ] ⚠️ 🎨 [S] **README を事実に合わせて書き直す** - 2026-12-03 の文面レビュー（Fable）で見つかった誤り: 開発手順（:89-98）は `pnpm run dev` の後で `dist` を読み込ませるが、`dev` はただの `vite` で `dist` を作らない（`package.json:9`、`vite.config.ts`）。手順どおりにやると読み込むものが無い（設定から読んだだけで未実行）。popup のショートカットが `Cmd` + `.` だけになっている（:59）。Windows / Linux は `Ctrl` + `.`（`public/manifest.json:42-43`）。「your Mac was sleeping」（:35）と書いているが Mac 専用ではない。「Snooze Settings」（:70）は実在せず、画面の見出しは「Settings」、サイトでは「Options」と呼んでいる。リリース手順（:104）の `manifest.json` は `public/manifest.json` の誤り。版番号が直書きされている `README.md:20`・`docs/index.html:40, :117`・`docs/ja/index.html:102` も手順に無い。「exactly when you need them」系の言い過ぎ（:35, :46）は上のストア entry と同じ。構成の問題: 見出しが「for pros」、「Why Snooooze?」と「Key Features」（:30-49）が同じことを 2 回言っている、Buy Me A Coffee がインストールのリンクより前にある。対応: サイトの見出しとリード文で始める。機能の 2 節は 1 つのリストにまとめる。開発手順は build → `dist` を読み込む流れに直し、`pnpm test` / `pnpm run typecheck` と `dev-docs/` へのリンクを足す。手で直す版番号のバッジは外す。文面は `/humanize` skill に通してから確定する。Done when: 上の誤りが全部直り、開発手順を新しい clone で実際に試し、`/humanize` を通した文面が PR に入っている

### 💡 Low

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
  - Done when: `pnpm exec vitest run` と `pnpm typecheck` が通り、テスト数が移行前から減っていない。build config に触れるので E2E のビルドチェックが通り、テンポラリのビルドを読み込んだ実ブラウザで、ポップアップからのスヌーズと復元が動く
- [ ] 💡 📦 [M] **React 19 に上げる** - react / react-dom 18 → 19、`@types/react` / `@types/react-dom` 19、react-day-picker 8 → 10（`package.json:28`。カレンダーは #178 で `today` prop を使っている。v9 で API が大きく変わったので shadcn の calendar wrapper も書き直しになる見込み）、lucide-react 0.330 → 1.x（`:26`。アイコン名が変わっていないか確かめる）。radix は React 19 に対応した版にする。ビルド・テスト系の major の後に行う
  - Done when: テストと typecheck が通り、実ブラウザでポップアップ（Pick Date のカレンダーを含む）とオプション画面が今と同じに見えて動く
- [ ] 💡 📦 [M] **Tailwind 4 に上げる** - tailwindcss 3 → 4、tailwind-merge 2 → 3（Tailwind 4 用）。v4 は設定を CSS に書く形になり、`tailwind.config.cjs` / `postcss.config.cjs` の扱いと shadcn のトークンが変わる。公式の upgrade tool と移行ガイドに従う。React 19 の後に行う
  - Done when: ビルド後の CSS で使っているクラスが生成されていること（ビルドチェック）、ポップアップとオプション画面を 3 種類の配色（appearance の default / vivid / heatmap、`src/types.ts:62`）で見比べて崩れが無いことを実ブラウザで確認している
- [ ] 💡 🖼 [S] **OGP 画像のキャッチコピーを今のサイトに合わせ、カードの表示を確かめる** - `docs/assets/ogp.png` の文言は旧コピー「Focus on now. Snooze for later.」のまま。#183 で見出し（`docs/index.html:57` の「Close a tab now. It reopens when you say.」）と `og:title`（:17）を変えたが、画像は作り直していない。`og:image:alt`（:23）は「The Snooooze logo」。デプロイ後に SNS のカードとして正しく出るかも、まだ誰も確かめていない。対応: 画像を 1200×630 で作り直し、文言を見出しに揃える（alt も中身に合わせる）。Done when: 新しい画像が入り、デプロイ後のカード（X / Facebook の debugger 等）でタイトル・説明・画像が今の文言で出ることを確かめ、PR に記録している
  - E2E: ブラウザ確認が要る（公開後のカード表示）
- [ ] ⏸ 💡 ✨ [S] **スコープ切替にタブ数を出して小さくする**（見た目の方向性をユーザーが決めるまで保留） - 「Window」は 1 キーでウィンドウ全体を閉じるのに枚数が出ない（`ScopeSelector.tsx:48-73`、タブは snooze 時にだけ取得 `Popup.tsx:247-253`）。「Selected tabs」は 1 枚でもこの表示（`ScopeSelector.tsx:39`）。対応案: 開いた時に `tabs.query({ currentWindow: true })` 1 回で両方の数を出し、1 行の 2 分割コントロール（`This tab` / `3 selected tabs` | `Window · 12 tabs`）に。design.md に従い 2–3 案で方向を確認してから。実 `chrome.*` の highlight 挙動に依るので E2E（ブラウザ確認）が要る
- [ ] ⏸ 💡 ✨ [M] **スヌーズ一覧に「今開く」「ウィンドウを復元」を明示**（見た目の方向性をユーザーが決めるまで保留） - タイトルのクリックで開くと同時に削除され、toast は「deleted」（`SnoozedList.tsx:163-171`、`useUndoDelete.ts:98`）。グループ見出しのクリックでウィンドウ全体が復元されるが、手がかりは下線だけ（`SnoozedList.tsx:106-124`）、名前は全部「Window Group」。対応案: 行に Open now / Delete のボタン、見出しは本物の `Restore window` ボタンにしてクリック対象から外す、グループ名を内容から（`Window · 5 tabs — GitHub, Notion, +3`）。undo 系の TODO 2 件と `useUndoDelete` が重なるので順に
