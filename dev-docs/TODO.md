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

- [ ] ⏸ 🚨 ✨ [M] **30 秒のデモ動画をストアに載せる** - CWS は YouTube の動画を掲載欄の先頭に出せる。内容: スヌーズする → 時間が来てタブが戻る、までを見せる。字幕は EN（音声なしで伝わること）。対応: 実ブラウザを録画して編集し、YouTube に上げ、CWS のプロモ動画欄に URL を入れる（ストアの言語設定は変えない。既定は英語のまま）
  - Done when: 動画が YouTube で公開され、CWS の掲載に URL が入って提出されている
- [ ] ⏸ 🖼 [S] **CWS のスクリーンショットを v0.3.7 のものに差し替える** - v0.3.7 の撮り直し分（各行に復元時刻が出る UI）は PR #239 で `docs/store/screenshot-*.png` に入れた。CWS の画像はまだ v0.3.6 時点のまま。対応: CWS のスクリーンショットを v0.3.7 のものに差し替えて提出する（既存画像を消す前にユーザーへ伝える。ストアの言語設定は変えない）
  - Done when: CWS に上がって提出されている

### ⚠️ Medium

> 2026-12-04 利用者を増やす施策（ユーザー GO）。文面（タイトル・説明・案内文・投稿文）はどれも Astra（`ask-codex` の escalation モデル）に相談しながら作る。

- [ ] ⏸ ⚠️ ✨ [S] **Reddit と Show HN にローンチ投稿を出す** - Product Hunt は投稿済み（ユーザー、2026-12-04 時点）。残りは Reddit（r/chrome_extensions、r/productivity）と Show HN。下書きは `dev-docs/launch-posts.md`。各コミュニティの自己宣伝ルールを先に読み、v0.3.6 のストアページが公開されてから出す。投稿はユーザーのアカウントで行うので、投稿前に文面を見せて GO を待つ
  - Done when: Reddit と Show HN に投稿され、URL が `dev-docs/launch-posts.md` に記録されている

- [ ] ⏸ ⚠️ ✨ [S] **Edge 版の掲載後にサイトと README から Edge へ案内する** - Edge Add-ons の掲載 URL は登録・審査を通るまで決まらないため、Edge 準備の entry では足していない。対応: 掲載後に `docs/index.html` / `docs/ja/index.html` / README に「Get it for Edge」リンクを足し、サイトの「Chrome 拡張機能」などの文言をブラウザ中立にする（ADR-033。privacy は Edge 準備の PR で対応済み）。Edge 158 (macOS) では、ビルドの読み込みとショートカット設定ページ（`edge://extensions/shortcuts`）への遷移（2026-12-04）、ポップアップ・オプションページ・ポップアップからのスヌーズ・Options からの手動復元・カレンダーで選んだ日時がスヌーズに入ること（2026-12-11、`pnpm e2e` の headless 実行）、メッセージで作ったスヌーズを期限後に popCheck アラームが手動の Restore なしで再オープンすること（2026-12-11、#245。実行の記録は下の 2026-12-11 の注記）まで確認済み。Partner Center への初回提出の前に残るのは、ショートカットの割り当て、割り当てたショートカットでスヌーズしてアラームで開き直るまで待つ README の通しの確認、通知の表示、privacy policy の問い合わせ（README のリリース手順）
  - Done when: 提出前の Edge での動作確認の結果が記録されており、サイト・README に Edge の掲載リンクがあり、サイトが Chrome 限定の言い方をしていない
  - 2026-12-11: `CHROME_FOR_TESTING=<Edge の実行ファイル> pnpm e2e` で Edge 158.0.4370.61 (macOS, headless) を 4 回（`19ee36c` で 2 回、`836dd3a` と `b330028` で各 1 回）走らせ、5 シナリオ（ポップアップ表示・オプションページとタブ切替・ポップアップからスヌーズと手動復元・カレンダーで選んだ日時の確認と手動復元・外観）がすべて PASS。復元はどれも Options から手動で行うもので、期限でのアラーム復元ではない。runner が Edge 内蔵拡張の service worker を拾う問題は同じ PR（#244）で修正。この 4 回の時点では、通知とアラームの発火はどのシナリオも扱っておらず未確認だった（アラームは下の #245 で確認）
  - 2026-12-11: アラームでの再オープンを e2e のシナリオ「due snoozes reopen on the alarm, without Restore」に足した（#245）。単独のタブとウィンドウグループを、ポップアップと同じ `snooze` メッセージで 20 秒後の期限でスヌーズし、Restore を押さずに 1 分ごとの popCheck アラームで両方が開き直り（グループは新しいウィンドウに）、一覧から消えることを見る。Edge 158.0.4370.61 (macOS, headless) では #245 の最終 head を含む各 head で 6 シナリオすべて PASS（SHA ごとの回数と結果は #245 の PR 説明の表）。ショートカットでのスヌーズからアラームまでの通しの流れ、ショートカットの割り当て、通知の表示は未確認のまま
### 💡 Low

- [ ] ⏸ 💡 🧪 [S] **E2E の admission verifier（`scripts/e2e/verify.mjs`）が意図して見ていない入力の穴を、実際に現れたら塞ぐ** - 範囲は `verify.mjs` の `sourcePaths` 冒頭のコメント（frozen scope）で凍結済み。現在わかっている穴: F2 — `node_modules` を経由するコミット済みのリンクは symlink のチェックをすり抜けうる。F6 — percent-encoded な `getURL` / `iconUrl` のパス（例: `getURL('help%20page.html')`）はデコードせず書かれたまま照合する。manifest のキー — `manifestPaths` が読むキーだけを検査し、それ以外（例: `theme.images`、`file_handlers[].icons`）のパスは見ない
  - 再開条件: Snooooze の build 入力に symlink された asset、encoded なパス、build plugin が作るリンク、または `manifestPaths` の外の manifest キーが実際に現れた時
  - Done when: 現れた入力の種類が verifier で検査され、その入力で失敗するテストがあり、`verify.mjs` の frozen-scope コメントから外されている
