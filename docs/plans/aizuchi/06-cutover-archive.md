# Stage 06 — cutover-archive 本番切り替えと元リポジトリのアーカイブ

## Context — 背景とリポジトリ状況

### なぜやるか

全体方針は [`00-overview.md`](00-overview.md)。**着手前に必ず読むこと。**

`apps/aizuchi` が本番（`aizuchi.gdgs.jp`）で一式動くようになったら、Firebase 版（`df-hackathon-2026.web.app`）からの切り替えと後片付けを行う。このステージはコード変更が少なく、**手順の実行と確認が主体**である。元リポジトリ `tenhou-Ravenclaw/danmaku-slide` は gdg-jp org へ移管してアーカイブし、ハッカソン提出物として履歴ごと保存する（モノレポには取り込まない）。

### 依存と対象範囲

- **先行ステージ**: Stage 05 まで全部（本番で投稿→弾幕→シェルが一周していること）
- **対象**: `apps/aizuchi/README.md` 等のドキュメント、元リポジトリ（移管・アーカイブ操作と README 1 行）、Firebase プロジェクト（コンソール操作）
- **本ステージで作らないもの**: 新機能。切り替えに必要な表示文言の変更のみ

### 読むべきもの

- [`00-overview.md`](00-overview.md) §1（移管・アーカイブの決定）・§6（インフラ準備）・§7（URL 変更のリスク）
- 元実装 `danmaku-slide/README.md` と `SECURITY.md` — 移管前に追記する案内の対象
- 元実装 `danmaku-slide/firebase.json` — 停止前に把握しておく配信物（`/app.html` の 302 など）

### 再利用する既存実装

- なし（手順ステージ）

---

## Design — 設計

### 1. 切り替え前チェックリスト（本番並行稼働の確認）

1. `aizuchi.gdgs.jp` で: 運営ログイン → イベント・トラック作成 → スマホ投稿 → overlay / stage / シェルで弾幕表示、受付停止、`/download/:os`
2. 実イベント 1 回（または社内リハーサル）で Firebase 版と並行運用し、本番負荷（会場 Wi-Fi・数十人投稿）で問題が出ないことを確認する

### 2. 元リポジトリの移管とアーカイブ

1. README 冒頭に案内を追記（アーカイブ後は編集できないため先にやる）:
   「開発は gdg-jp/gdgjp の `apps/aizuchi/` に移行した。本リポジトリは GDGoC Japan DevFest Hackathon 2026 提出時点の姿を保存したアーカイブである」+ 本番 URL の変更（`df-hackathon-2026.web.app` → `aizuchi.gdgs.jp`）
2. org へ移管する（リポジトリ管理者権限で。GitHub が旧 URL からのリダイレクトを張る）。**`gh repo transfer` というサブコマンドは存在しない**ので、API 経由 `gh api repos/tenhou-Ravenclaw/danmaku-slide/transfer -f new_owner=gdg-jp` か、Web UI（Settings → Danger Zone → Transfer ownership）で行う
3. org 側でリポジトリ設定 → Archive

### 3. Firebase 版の停止

1. Firestore の書き込みを止める: Security Rules を全面 deny に差し替えてデプロイ（投稿が新 URL に行かず旧 QR に行くのを検知できるよう、投稿ページに移行案内を出してから）
2. 旧投稿ページ・stage ページに「aizuchi.gdgs.jp へ移行した」案内と新 URL リンクを数週間出す（Hosting はしばらく残す）
3. 案内期間終了後、Firebase Hosting を停止し、GCP プロジェクトを削除（30 日の猶予付き削除）

### 4. モノレポ側ドキュメント

- `apps/aizuchi/README.md`: 「元実装」節にアーカイブ済みリポジトリへのリンクと、設計が変わった点（Firestore→DO、Rules→サーバーコード、拡張廃止）の要約を記載
- ルート `CLAUDE.md` の `apps/aizuchi` 項が Stage 01 時点の記述のままなら現状に合わせて更新

### 制約

- **旧リポジトリに移管後の機能変更を入れない**: README への案内追記のみ。アーカイブが提出物の保存である以上、履歴を汚さない
- **Firebase の停止は案内→deny→削除の順を守る**: いきなり削除すると、印刷済みの旧 QR を読んだ観客が無言のエラーを見る。移行案内の期間を挟む
- **`df-hackathon-2026.web.app` の URL を踏む外部リンク（ハッカソンの提出ページ等）が残ることは許容する**: GCP プロジェクト削除後は 404 になる。提出物の正本はアーカイブ済みリポジトリ

---

## Files to touch — 変更ファイル

### 元リポジトリ（`danmaku-slide`、移管前に）

- `README.md`（移行案内の追記）
- `public/post.html` / `public/stage.html` 側の移行案内（実装は既存の流儀に合わせた最小変更）
- `firestore.rules`（案内期間後に全面 deny へ）

### モノレポ

- `apps/aizuchi/README.md`、ルート `CLAUDE.md`

---

## Verification — 完了条件と検証

### 完了条件

1. 実イベント（またはリハーサル）1 回を `aizuchi.gdgs.jp` だけで完走
2. 旧リポジトリが `gdg-jp` org 配下で archived になり、旧 URL からリダイレクトされる
3. 旧投稿ページに移行案内が出て、案内期間後に Firestore への書き込みが deny される
4. GCP プロジェクトの削除がスケジュールされる

### コマンド

```sh
# 移管（リポジトリ管理者で。gh repo transfer は存在しないため API を叩く）
gh api repos/tenhou-Ravenclaw/danmaku-slide/transfer -f new_owner=gdg-jp
# アーカイブ
gh repo archive gdg-jp/danmaku-slide
# 旧 Rules の deny デプロイ（旧リポジトリ側で）
npm run deploy
```

### 回帰として固定すべきテスト

- なし（コード変更が最小の手順ステージ）。モノレポ側は既存テストが通ることのみ確認する

### 手動 E2E

1. 旧 URL `https://github.com/tenhou-Ravenclaw/danmaku-slide` がリダイレクトされることを確認
2. 旧投稿ページを開き、移行案内と新 URL リンクを確認
3. deny デプロイ後、旧投稿ページからの投稿がエラー表示になることを確認
4. `aizuchi.gdgs.jp` の全導線（投稿・overlay・stage・download）を最終確認
