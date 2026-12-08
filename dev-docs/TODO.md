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

> 2026-12-04 利用者を増やす施策の第 2 弾（ユーザー GO）。外向きの文面は Astra（`ask-codex` の escalation モデル）に相談しながら作る。外部サービスへの登録・公開・送信の前には exec summary を出して GO を待つ。 2026-12-08: 外部登録・公開・ユーザーのアカウントでの操作を含むため /next-todo では回さず ⏸ で保留（ユーザー判断）。v0.3.6 の公開後に対話しながら進める。

- [ ] ⏸ 🚨 ✨ [M] **「Tab Snooze の代替」として見つけてもらう** - 乗り換え先を探す人に届くようにする。対応: (1) GitHub Pages に "Tab Snooze alternative" の比較ページを 1 枚足す（`docs/` 配下、EN。事実だけを書き、相手を貶めない。相手側の現状は公開情報で確かめ、出典を PR に残す）。トップページからリンクする。(2) AlternativeTo に Snooooze を登録する（Tab Snooze などの代替として）
  - Done when: 比較ページが公開されトップからたどれる。AlternativeTo に登録の申請が送られている（掲載 URL か申請中の旨を記録）
- [ ] ⏸ 🚨 ✨ [M] **30 秒のデモ動画をストアに載せる** - CWS は YouTube の動画を掲載欄の先頭に出せる。内容: スヌーズする → 時間が来てタブが戻る、までを見せる。字幕は EN（音声なしで伝わること）。対応: 実ブラウザを録画して編集し、YouTube に上げ、CWS のプロモ動画欄に URL を入れる（ストアの言語設定は変えない。既定は英語のまま）
  - Done when: 動画が YouTube で公開され、CWS の掲載に URL が入って提出されている
- [ ] ⏸ 🚨 🔧 [S] **GitHub Pages を Search Console で確認し、CWS の「公式 URL」を設定する** - v0.3.6 では未確認のため空にしてある。対応: `https://mtskf.github.io/Snooooze/` を Search Console に登録し（HTML ファイルか meta タグを `docs/` に置く方式）、確認後に CWS の「公式 URL」で選ぶ
  - Done when: Search Console で所有権が確認済み、CWS の「公式 URL」が設定されて提出されている
- [ ] ⏸ 🚨 🖼 [S] **マーキー用プロモ画像（1400×560）を新しくする** - 小さいタイル（`docs/store/promo-tile-440x280.png`）とスクリーンショットは v0.3.6 で新しくしたが、マーキーだけ古いまま。Featured の特集枠で使われる。design.md に従い、小さいタイルと同じ見た目で作る。ストアの既存画像を消す前にユーザーへ伝える
  - Done when: `docs/store/` に新しい 1400×560 の画像があり、CWS に上がって提出されている

### ⚠️ Medium

> 2026-12-04 利用者を増やす施策（ユーザー GO）。文面（タイトル・説明・案内文・投稿文）はどれも Astra（`ask-codex` の escalation モデル）に相談しながら作る。

- [ ] ⏸ ⚠️ ✨ [S] **Reddit と Show HN にローンチ投稿を出す** - Product Hunt は投稿済み（ユーザー、2026-12-04 時点）。残りは Reddit（r/chrome_extensions、r/productivity）と Show HN。下書きは `dev-docs/launch-posts.md`。各コミュニティの自己宣伝ルールを先に読み、v0.3.6 のストアページが公開されてから出す。投稿はユーザーのアカウントで行うので、投稿前に文面を見せて GO を待つ
  - Done when: Reddit と Show HN に投稿され、URL が `dev-docs/launch-posts.md` に記録されている

- [ ] ⏸ ⚠️ ✨ [S] **Edge 版の掲載後にサイトと README から Edge へ案内する** - Edge Add-ons の掲載 URL は登録・審査を通るまで決まらないため、Edge 準備の entry では足していない。対応: 掲載後に `docs/index.html` / `docs/ja/index.html` / README に「Get it for Edge」リンクを足し、サイトの「Chrome 拡張機能」などの文言をブラウザ中立にする（ADR-033。privacy は Edge 準備の PR で対応済み）。Edge では 2026-12-04 に Edge 158 (macOS) でビルドの読み込みとショートカット設定ページ（`edge://extensions/shortcuts`）への遷移までは確認済み。ポップアップ・スヌーズと復元・通知・アラームは未確認なので、Partner Center への初回提出の前に Edge で確かめる
  - Done when: 提出前の Edge での動作確認の結果が記録されており、サイト・README に Edge の掲載リンクがあり、サイトが Chrome 限定の言い方をしていない
### 💡 Low

- [ ] 🚧 💡 🐛 [S] **プリセットの日時計算もホストのタイムゾーンに依らない形にする** - `getTime`（`timeUtils.ts`）のプリセット（Tomorrow など）は今も date-fns-tz の `fromZonedTime` を使う。`fromZonedTime` は DST の fold / gap をホストのタイムゾーンによって違う向きに解決するため、DST の切り替え日に設定のタイムゾーンとホストのものが違うと「Tomorrow」と Pick Date で同じ `start-day` の時刻がずれうる（Pick Date と Repeat は ADR-034 で `wallTimeToInstant` に移行済み）。対応: プリセットの壁時計 → instant 変換を `wallTimeToInstant` に寄せる (branch: fix/preset-time-wall-clock)
  - Done when: DST の切り替え日に、設定とホストのタイムゾーンが違っても「Tomorrow」と Pick Date が同じ instant になることを、`TZ` を変えた複数ホストでのテストで pin している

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
  - (4) 削除とグループ復元のメッセージ配線: `messages.ts:213-234` の `REMOVE_SNOOZED_TAB` / `REMOVE_WINDOW_GROUP` / `RESTORE_WINDOW_GROUP` と、必須フィールドの検証（`:94-97`、`:106-109`）。it.each で `dispatchMessage` から正しい service に正しい引数で届くことを見る。あわせて Options のグループ見出しのクリックで `RESTORE_WINDOW_GROUP` が groupId 付きで送られ、一覧を取り直すこと（`Options.tsx:191-199`）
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
