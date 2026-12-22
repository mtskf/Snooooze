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

### ⚠️ Medium

> 2026-12-04 利用者を増やす施策（ユーザー GO）。文面（タイトル・説明・案内文・投稿文）はどれも Astra（`ask-codex` の escalation モデル）に相談しながら作る。

- [ ] ⏸ ⚠️ ✨ [S] **Reddit と Show HN にローンチ投稿を出す** - Product Hunt は投稿済み（ユーザー、2026-12-04 時点）。残りは Reddit（r/chrome_extensions、r/productivity）と Show HN。下書きは `dev-docs/launch-posts.md`。各コミュニティの自己宣伝ルールを先に読み、v0.3.6 のストアページが公開されてから出す。投稿はユーザーのアカウントで行うので、投稿前に文面を見せて GO を待つ
  - Done when: Reddit と Show HN に投稿され、URL が `dev-docs/launch-posts.md` に記録されている

- [ ] ⏸ ⚠️ ✨ [S] **Edge 版の掲載後にサイトと README から Edge へ案内する** - Edge Add-ons の掲載 URL は登録・審査を通るまで決まらないため、Edge 準備の entry では足していない。対応: 掲載後に `docs/index.html` / `docs/ja/index.html` / README に「Get it for Edge」リンクを足し、サイトの「Chrome 拡張機能」などの文言をブラウザ中立にする（ADR-033。privacy は Edge 準備の PR で対応済み）。Edge 158 (macOS) では、ビルドの読み込みとショートカット設定ページ（`edge://extensions/shortcuts`）への遷移（2026-12-04）、ポップアップ・オプションページ・ポップアップからのスヌーズ・Options からの手動復元・カレンダーで選んだ日時がスヌーズに入ること（2026-12-11、`pnpm e2e` の headless 実行）、メッセージで作ったスヌーズを期限後に popCheck アラームが手動の Restore なしで再オープンすること（2026-12-11、#245。実行の記録は下の 2026-12-11 の注記）まで確認済み。Edge 159 (macOS, 実機) で、割り当てたショートカットでスヌーズしてアラームで開き直るまでの README の通しの確認も PASS（2026-12-15、下の注記）。同じ日の 2 回目で、再読み込みせずに開いていた Options への ⌘. の反映（タブが見えた時の再取得）と、通知の画面表示も PASS（下の注記）。Partner Center への初回提出の前に残るのは、`edge://extensions/shortcuts` の入力欄で実際の物理キーボードからショートカットを割り当てること（Edge 自身の UI の確認で、合成入力ではできない。拡張の動作の妨げではない）と、privacy policy の問い合わせ（README のリリース手順）
  - Done when: 提出前の Edge での動作確認の結果が記録されており、サイト・README に Edge の掲載リンクがあり、サイトが Chrome 限定の言い方をしていない
  - 2026-12-11: `CHROME_FOR_TESTING=<Edge の実行ファイル> pnpm e2e` で Edge 158.0.4370.61 (macOS, headless) を 4 回（`19ee36c` で 2 回、`836dd3a` と `b330028` で各 1 回）走らせ、5 シナリオ（ポップアップ表示・オプションページとタブ切替・ポップアップからスヌーズと手動復元・カレンダーで選んだ日時の確認と手動復元・外観）がすべて PASS。復元はどれも Options から手動で行うもので、期限でのアラーム復元ではない。runner が Edge 内蔵拡張の service worker を拾う問題は同じ PR（#244）で修正。この 4 回の時点では、通知とアラームの発火はどのシナリオも扱っておらず未確認だった（アラームは下の #245 で確認）
  - 2026-12-11: アラームでの再オープンを e2e のシナリオ「due snoozes reopen on the alarm, without Restore」に足した（#245）。単独のタブとウィンドウグループを、ポップアップと同じ `snooze` メッセージで 20 秒後の期限でスヌーズし、Restore を押さずに 1 分ごとの popCheck アラームで両方が開き直り（グループは新しいウィンドウに）、一覧から消えることを見る。Edge 158.0.4370.61 (macOS, headless) では #245 の最終 head を含む各 head で 6 シナリオすべて PASS（SHA ごとの回数と結果は #245 の PR 説明の表）。ショートカットでのスヌーズからアラームまでの通しの流れ、ショートカットの割り当て、通知の表示は未確認のまま
  - 2026-12-15: Edge 159.0.4402.55 (macOS, 実機・新しい一時プロファイル) で main `a4aa468` のビルドを `--load-extension` で読み込んで確認。ショートカット: 未割り当てで始まった（`edge://extensions/shortcuts` は `⌘.` を表示するが Options は「Not set」、ADR-033 と同じ）。入力欄の鉛筆から `⌘.` を合成キー入力（System Events / CGEvent）で押しても「Include Ctrl, Alt, or ⌘」と出て記録されず、ほかの修飾キーの組み合わせも同じだったため、同じページの DevTools から `chrome.developerPrivate.updateExtensionCommand` で `Command+Period` を割り当てた（`getExtensionInfo` は `keybinding: "⌘."`, `isActive: true`）。Options のタブを再読み込みすると `⌘.` を表示した（読み込み時の取得の確認で、PASS）。README のとおり再読み込みせずに Options へ戻って表示が変わるか（タブが見えた時の再取得）と、入力欄に実際のキーボードで割り当てる手順は未確認。スヌーズとアラーム: https://example.com のタブで `⌘.`（ブラウザのショートカットとして送信）でポップアップが開き、`L`（Later today、+1 時間）で 13:05 にタブが閉じて一覧に 2:05 pm で載った。Edge を再起動せず Restore も押さずに待つと、期限の 14:05 から 14:05:58（20 秒ごとの確認で見つけた時刻）までにタブが同じウィンドウに開き直り、一覧は 0 件になった。PASS。通知: service worker の DevTools で README のコマンドを 3 回実行し、`getPermissionLevel()` は `granted`、`getAll()` は作った通知を返したが、macOS の通知は画面に出なかった（直後と 2 秒後の画面で確認）。macOS の通知設定（`com.apple.ncprefs`）に Edge の登録がなく、Edge の Alerts helper も起動していなかった。システム設定は変えていないため未確認
  - 2026-12-15（2 回目）: Edge 159 (macOS, 実機・新しい一時プロファイル)、main `a4aa468` の同じビルド。ショートカット: `edge://extensions/shortcuts` の編集モードで、cmux-cua の CGEvent のホットキー（cmd フラグ付き）から ⌘. を送っても「Include Ctrl, Alt, or ⌘」と拒否された。System Events も CGEvent も合成入力ではこの手順はできないため、`developerPrivate.updateExtensionCommand` で割り当てた（`getExtensionInfo` は `keybinding:"⌘."` を返した）。Options の再取得: 開いていた Options のタブへ再読み込みせずに戻る（スクロール位置は保持）と、約 1 秒以内に Global shortcut に ⌘. が出た。PASS。タブが見えた時の再取得を確認できた。通知: 最初の README のコマンド（`create`）は通知の ID を返し、`getPermissionLevel()` は `granted` だったが、何も画面に表示されなかった。macOS のシステム設定 > 通知で Microsoft Edge の「通知を許可」を On にし（Off だった。通知スタイルは「一時的」、つまりバナー）、README のコマンドを再実行すると、右上にタイトル「Snooooze」・本文「test」のバナーが Snooooze のアイコン付きで出た。PASS。先の「表示されない」は、Edge の macOS 通知が Off だったためで、拡張の問題ではなかった

- [ ] ⏸ ⚠️ 🧪 [M] **code review の eval を再開し、REVIEW.md の要否を決める** - 過去の PR で `/code-review` の精度を測る eval セット（`/eval-builder`、`.claude/code-review/eval/`）。バグ PR 20 件と健全な PR 16 件を保存済み（うち 12 件は検証用）。1 回目の実行（2026-12-19T02-38-19Z）は、トークン制限のため途中で止めた（CLI の表示: 「Unfinished 17 cases」「The 51 reviews left would cost at least $27.17」）。有料の実行を含むため /next-todo では回さない
  - 再開条件: 2026-12-22（火）14:00 以降（メルボルン時間）。停止したセッションが開いていれば 14:07 に自動で再開する。閉じていれば `claude code-review eval run --continue --model claude-opus-5-5` を手で実行する（先に `claude code-review eval show` で、もう再開・完了していないか確かめる）
  - 手順: (1) 続きを完了させる (2) 何も変えずにもう 1 回実行し、点数の偶然の揺れを測る (3) `/clear` した新しいセッションで `/eval-builder` を開き、見逃しやノイズが多ければ REVIEW.md を 1 か所ずつ変えて比べる
  - 注意: eval フォルダは Git の無視対象で、未コミット（このマシンにしかない）。終わるまで消したり編集したりしない。検証用のケースを見ないよう、`cases.yaml` と `results/` は開かない。コミットする時は `cases.yaml`・`config.yaml`・`.gitignore` の 3 ファイルを `git add -f` で足す
  - 2026-12-22 の結果: 変更なしの実行が 2 回完了（2026-12-22T05-19-47Z、2026-12-22T06-12-36Z。差は偶然の範囲内）。REVIEW.md は足さない。理由: 多いノイズは既存バグと nit で、`/code-review` の説明では普段のレビュー（Opus 5.5 以降、max 以外）は元から省く。Astra も同じ結論。残り: eval セットを push するか決める
  - Done when: 変更なしの実行が 2 回完了し、REVIEW.md を足すかどうかの判断と理由が記録され、eval セットをコミットするかが決まっている

### 💡 Low

- [ ] 💡 🐛 [S] **復元に失敗したタブの一覧が上書きされ、再試行と通知が止まらない** - コードを読んで確認。実ブラウザでは未検証。`handleFailedTabs`（`src/background/snoozeLogic.ts:918-967`）の 2 点: (1) `failedRestoreTabs` を失敗のたびに丸ごと書き換える（:948-955）。通知も同じ ID なので、タブ A の失敗を見る前に B が失敗すると、ダイアログ（`src/options/Options.tsx:193`）には B しか出ない。後の再試行で開けたタブも一覧から消えない。(2) 失敗回数を持たず、毎回 5 分後に再スケジュールして通知する（:919、:960）。開けないままのタブがあると、5 分ごとの再試行と通知がずっと続く。開けない URL は保存時に弾いているので、起きる頻度は低い見込み
  - 対応: (1) 失敗を ID で既存の一覧に足し、復元か削除が済んだタブは外す (2) 続けて失敗した時に通知と自動の再試行をどう止めるかを決める（タブは消さず、手動で復元できるまま残す）
  - Done when: A の後に B が失敗すると両方がダイアログに出て、復元済みのタブは出ない。失敗が続いても通知が無限に出ない。どちらも修正前のコードで落ちるテストがあり、`dev-docs/SPEC.md` の再試行の説明が合っている

- [ ] ⏸ 💡 🧪 [S] **E2E の admission verifier（`scripts/e2e/verify.mjs`）が意図して見ていない入力の穴を、実際に現れたら塞ぐ** - 範囲は `verify.mjs` の `sourcePaths` 冒頭のコメント（frozen scope）で凍結済み。現在わかっている穴: F2 — `node_modules` を経由するコミット済みのリンクは symlink のチェックをすり抜けうる。F6 — percent-encoded な `getURL` / `iconUrl` のパス（例: `getURL('help%20page.html')`）はデコードせず書かれたまま照合する。manifest のキー — `manifestPaths` が読むキーだけを検査し、それ以外（例: `theme.images`、`file_handlers[].icons`）のパスは見ない
  - 再開条件: Snooooze の build 入力に symlink された asset、encoded なパス、build plugin が作るリンク、または `manifestPaths` の外の manifest キーが実際に現れた時
  - Done when: 現れた入力の種類が verifier で検査され、その入力で失敗するテストがあり、`verify.mjs` の frozen-scope コメントから外されている
