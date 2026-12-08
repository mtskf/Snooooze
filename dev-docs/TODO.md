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
- [ ] ⏸ 🖼 [S] **次のリリースでストアのスクリーンショットを撮り直す** - `docs/store/screenshot-*.png` は v0.3.6 時点の UI。PR #223 でポップアップの各行に復元時刻が出るようになったので、実物と合わなくなる。対応: 次のリリース時に新しいビルドで撮り直し、CWS の画像を差し替える（既存画像を消す前にユーザーへ伝える。ストアの言語設定は変えない）
  - Done when: 新しいスクリーンショットが `docs/store/` にあり、CWS に上がって提出されている

### ⚠️ Medium

> 2026-12-04 利用者を増やす施策（ユーザー GO）。文面（タイトル・説明・案内文・投稿文）はどれも Astra（`ask-codex` の escalation モデル）に相談しながら作る。

- [ ] ⏸ ⚠️ ✨ [S] **Reddit と Show HN にローンチ投稿を出す** - Product Hunt は投稿済み（ユーザー、2026-12-04 時点）。残りは Reddit（r/chrome_extensions、r/productivity）と Show HN。下書きは `dev-docs/launch-posts.md`。各コミュニティの自己宣伝ルールを先に読み、v0.3.6 のストアページが公開されてから出す。投稿はユーザーのアカウントで行うので、投稿前に文面を見せて GO を待つ
  - Done when: Reddit と Show HN に投稿され、URL が `dev-docs/launch-posts.md` に記録されている

- [ ] ⏸ ⚠️ ✨ [S] **Edge 版の掲載後にサイトと README から Edge へ案内する** - Edge Add-ons の掲載 URL は登録・審査を通るまで決まらないため、Edge 準備の entry では足していない。対応: 掲載後に `docs/index.html` / `docs/ja/index.html` / README に「Get it for Edge」リンクを足し、サイトの「Chrome 拡張機能」などの文言をブラウザ中立にする（ADR-033。privacy は Edge 準備の PR で対応済み）。Edge では 2026-12-04 に Edge 158 (macOS) でビルドの読み込みとショートカット設定ページ（`edge://extensions/shortcuts`）への遷移までは確認済み。ポップアップ・スヌーズと復元・通知・アラームは未確認なので、Partner Center への初回提出の前に Edge で確かめる
  - Done when: 提出前の Edge での動作確認の結果が記録されており、サイト・README に Edge の掲載リンクがあり、サイトが Chrome 限定の言い方をしていない
### 💡 Low

- [ ] 🚧 💡 📦 [M] **ビルド・テスト系の major を上げる（vite 8 / vitest 5）** - 2026-12-03 の `pnpm outdated`: vite 7 → 8、vitest 4 → 5（`@vitest/coverage-v8` も 5）、`@vitejs/plugin-react` 4 → 6、jsdom 27 → 31、`@testing-library/jest-dom` 6 → 8。`@types/node` は最新の 26 でなく、手元の Node 24 に合わせて 24 にする。各 major の移行ガイドを読み、設定（`vite.config.*`、vitest の設定）と破壊的変更に当たる箇所だけ直す。「Dependabot alert をまとめて解消する」entry の後に行う (branch: chore/bump-vite8-vitest5)
  - Done when: `pnpm exec vitest run` と `pnpm typecheck` が通り、テスト数が移行前から減っていない。build config に触れるので E2E のビルドチェックが通り、テンポラリのビルドを読み込んだ実ブラウザで、ポップアップからのスヌーズと復元が動く
- [ ] 💡 📦 [S] **jsdom を 31 に上げる（Node 24.15+ に上げた後）** - jsdom 30 / 31 は engines が `^22.22.2 || ^24.15.0 || >=26.0.0` で、手元の Node 24.12 では範囲外。そのため vite 8 / vitest 5 の bump では engines を満たす最新の jsdom 29 に止めた。Node を 24.15 以上にしてから（ユーザーの環境の更新。worker はしない）jsdom を最新に上げ、移行ガイドの破壊的変更だけ直す
  - Done when: `node -v` が 24.15 以上で、jsdom が最新 stable になり、`pnpm exec vitest run` と `pnpm typecheck` が通ってテスト数が減っていない
- [ ] 💡 📦 [M] **React 19 に上げる** - react / react-dom 18 → 19、`@types/react` / `@types/react-dom` 19、react-day-picker 8 → 10（`package.json:28`。カレンダーは #178 で `today` prop を使っている。v9 で API が大きく変わったので shadcn の calendar wrapper も書き直しになる見込み）、lucide-react 0.330 → 1.x（`:26`。アイコン名が変わっていないか確かめる）。radix は React 19 に対応した版にする。ビルド・テスト系の major の後に行う
  - Done when: テストと typecheck が通り、実ブラウザでポップアップ（Pick Date のカレンダーを含む）とオプション画面が今と同じに見えて動く
- [ ] 💡 📦 [M] **Tailwind 4 に上げる** - tailwindcss 3 → 4、tailwind-merge 2 → 3（Tailwind 4 用）。v4 は設定を CSS に書く形になり、`tailwind.config.cjs` / `postcss.config.cjs` の扱いと shadcn のトークンが変わる。公式の upgrade tool と移行ガイドに従う。React 19 の後に行う
  - Done when: ビルド後の CSS で使っているクラスが生成されていること（ビルドチェック）、ポップアップとオプション画面を 3 種類の配色（appearance の default / vivid / heatmap、`src/types.ts:62`）で見比べて崩れが無いことを実ブラウザで確認している
- [ ] 💡 🖼 [S] **OGP 画像のキャッチコピーを今のサイトに合わせ、カードの表示を確かめる** - `docs/assets/ogp.png` の文言は旧コピー「Focus on now. Snooze for later.」のまま。#183 で見出し（`docs/index.html:57` の「Close a tab now. It reopens when you say.」）と `og:title`（:17）を変えたが、画像は作り直していない。`og:image:alt`（:23）は「The Snooooze logo」。デプロイ後に SNS のカードとして正しく出るかも、まだ誰も確かめていない。対応: 画像を 1200×630 で作り直し、文言を見出しに揃える（alt も中身に合わせる）。Done when: 新しい画像が入り、デプロイ後のカード（X / Facebook の debugger 等）でタイトル・説明・画像が今の文言で出ることを確かめ、PR に記録している
  - E2E: ブラウザ確認が要る（公開後のカード表示）
- [ ] ⏸ 💡 ✨ [S] **スコープ切替にタブ数を出して小さくする**（見た目の方向性をユーザーが決めるまで保留） - 「Window」は 1 キーでウィンドウ全体を閉じるのに枚数が出ない（`ScopeSelector.tsx:48-73`、タブは snooze 時にだけ取得 `Popup.tsx:247-253`）。「Selected tabs」は 1 枚でもこの表示（`ScopeSelector.tsx:39`）。対応案: 開いた時に `tabs.query({ currentWindow: true })` 1 回で両方の数を出し、1 行の 2 分割コントロール（`This tab` / `3 selected tabs` | `Window · 12 tabs`）に。design.md に従い 2–3 案で方向を確認してから。実 `chrome.*` の highlight 挙動に依るので E2E（ブラウザ確認）が要る
- [ ] ⏸ 💡 ✨ [M] **スヌーズ一覧に「今開く」「ウィンドウを復元」を明示**（見た目の方向性をユーザーが決めるまで保留） - タイトルのクリックで開くと同時に削除され、toast は「deleted」（`SnoozedList.tsx:163-171`、`useUndoDelete.ts:98`）。グループ見出しのクリックでウィンドウ全体が復元されるが、手がかりは下線だけ（`SnoozedList.tsx:106-124`）、名前は全部「Window Group」。対応案: 行に Open now / Delete のボタン、見出しは本物の `Restore window` ボタンにしてクリック対象から外す、グループ名を内容から（`Window · 5 tabs — GitHub, Notion, +3`）。undo 系の TODO 2 件と `useUndoDelete` が重なるので順に
