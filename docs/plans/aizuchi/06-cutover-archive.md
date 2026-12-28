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

アーカイブ後のリポジトリは読み取り専用となりコミットできないため、**§3 の全変更（`public/migration-map.json`・移行案内ページ・全面 deny 版 `firestore.rules`）と本節の README 追記をすべてコミットし、移行案内の公開および deny 版 Rules のデプロイまで完了した後に**移管・アーカイブを行う。

1. README 冒頭に案内を追記（アーカイブ後は編集できないため先にやる）:
   「開発は gdg-jp/gdgjp の `apps/aizuchi/` に移行した。本リポジトリは GDGoC Japan DevFest Hackathon 2026 提出時点の姿を保存したアーカイブである」+ 本番 URL の変更（`df-hackathon-2026.web.app` → `aizuchi.gdgs.jp`）
2. §3 の手順 1〜3（移行マップ作成・案内ページ更新・全面 deny 版 `firestore.rules` のコミット、Hosting 移行案内のデプロイ、公開確認直後の Rules deny デプロイ）をすべて完了させる
3. org へ移管する（リポジトリ管理者権限で。GitHub が旧 URL からのリダイレクトを張る）。**`gh repo transfer` というサブコマンドは存在しない**ので、API 経由 `gh api repos/tenhou-Ravenclaw/danmaku-slide/transfer -f new_owner=gdg-jp` か、Web UI（Settings → Danger Zone → Transfer ownership）で行う
4. org 側でリポジトリ設定 → Archive

### 3. Firebase 版の停止と旧 QR の移行マッピング

旧 QR / 印刷物の URL はイベント ID とトラック ID の組（`/post.html?e=<eventId>&t=<trackId>`、チラシ用は `/e/<eventId>`。ID は `ids.mjs` の紛れない文字アルファベット）を含むのに対し、新版の投稿 URL `/t/:trackId` は新規発行の UUID を使うため、**ID だけでは新 URL に辿り着けない**。さらに `aizuchi.gdgs.jp` のトップは運営ログイン必須なので、トップへの誘導は観客には案内にならない。移行案内は必ず「対応する新 URL そのもの」へ繋ぐ:

1. **移行マッピングの用意**: 案内期間中も使うトラックについて、新版（aizuchi 運営画面）でイベント・トラックを作成し、旧 `(eventId, trackId)` → 新 `/t/:trackId` の対応表を旧リポジトリの `public/migration-map.json` として作る（形式例: `{ "tracks": { "<e>/<t>": "https://aizuchi.gdgs.jp/t/<uuid>" }, "events": { "<e>": [ { "name": "Track A", "url": "https://aizuchi.gdgs.jp/t/<uuid>" }, … ] } }`。`events` はチラシ QR `/e/<eventId>` 用。旧 `/e/<eventId>` は `ids.mjs` の ID で**複数トラックから選ぶ picker** だったため、代表 1 本の URL へ写す短絡はしない — どのトラックの観客かはページ側では決められない。値は対応する**全トラックの名前付き一覧**とし、トラックが 1 本のイベントも同じ一覧形式で持つ）
2. **旧ページの移行案内とデプロイ**: `post.html` / `stage.html`（トラック単位）はクエリの ID で `tracks` を引き、**対応があれば**「aizuchi.gdgs.jp へ移行しました」と対応する新 URL への目立つリンク（タップ 1 回で投稿ページに到達）を表示する。イベントページ（`/e/<eventId>`）は `events` を引き、**対応があれば**元の picker と同じ選択体験で**全トラックの名前付き一覧**を表示し、各行を対応する新 `/t/:trackId` へのリンクにする（代表 1 本へ飛ばさない）。**対応がなければ（終了済みトラック・イベント）**「このイベントは終了しました」の終了案内を表示し、ログインが必要なトップへは誘導しない。実装は既存の静的ページの流儀に合わせた最小変更とし、先に Hosting のみデプロイして移行案内が表示されることを確認する
3. **Firestore の書き込みを止める（移行案内公開の直後）**: Security Rules を全面 deny に差し替えて旧リポジトリへコミットし、**移行案内を公開して表示確認できた直後に**（案内期間の終了を待たず）Firestore Rules をデプロイする。投稿が新 URL に行かず旧 QR へ飛んでしまった場合にすぐエラーで検知でき、廃止済みの Firestore へ新規投稿が溜まるのを防ぐ
4. **旧リポジトリの移管とアーカイブ**: 上記 1〜3 および §2 の README 追記がすべて旧リポジトリにコミット済みでデプロイ完了していることを確認したうえで、§2 の手順 3〜4（移管・アーカイブ）を実行する
5. 移行案内は数週間出す（Hosting はそのまま残す）
6. 案内期間終了後、Firebase Hosting を停止し、GCP プロジェクトを削除（30 日の猶予付き削除）

### 4. モノレポ側ドキュメント

- `apps/aizuchi/README.md`: 「元実装」節にアーカイブ済みリポジトリへのリンクと、設計が変わった点（Firestore→DO、Rules→サーバーコード、拡張廃止）の要約を記載
- `docs/applications.md` の `apps/aizuchi` 項が Stage 01 時点の記述のままなら現状に合わせて更新（アプリ一覧の正本はここ。ルート `CLAUDE.md` は `AGENTS.md` へのシンボリックリンクで、`apps/` 一覧を持たない）

### 制約

- **旧リポジトリに移管後の変更を入れない**: 移管・アーカイブ前の必要変更（README 案内・`public/migration-map.json`・案内ページ・全面 deny 版 `firestore.rules`）のみに限定し、機能変更は入れない。アーカイブが提出物の保存である以上、履歴を汚さない
- **Firebase の停止は案内→deny→削除の順を守る**: いきなり削除すると、印刷済みの旧 QR を読んだ観客が無言のエラーを見る。移行案内の期間を挟む
- **`df-hackathon-2026.web.app` の URL を踏む外部リンク（ハッカソンの提出ページ等）が残ることは許容する**: GCP プロジェクト削除後は 404 になる。提出物の正本はアーカイブ済みリポジトリ

---

## Files to touch — 変更ファイル

### 元リポジトリ（`danmaku-slide`、移管・アーカイブ前に全件コミット）

- `README.md`（移行案内の追記）
- `public/migration-map.json`（新規。旧 `(eventId, trackId)` → 新 `/t/:trackId` の対応表 — Design §3）
- `public/post.html` / `public/stage.html` / イベントページ側の移行案内と終了案内（実装は既存の流儀に合わせた最小変更）
- `firestore.rules`（全面 deny 版をコミットし、移行案内の公開確認直後にデプロイ）

### モノレポ

- `apps/aizuchi/README.md`、`docs/applications.md`

---

## Verification — 完了条件と検証

### 完了条件

1. 実イベント（またはリハーサル）1 回を `aizuchi.gdgs.jp` だけで完走
2. 旧リポジトリが全変更（移行マップ・案内ページ・全面 deny 版 `firestore.rules`・README 追記）をコミット済みかつデプロイ済みの状態で `gdg-jp` org 配下に archived となり、旧 URL からリダイレクトされる
3. 旧投稿ページに移行案内が出て、案内期間中のトラックは旧 QR から対応する新 `/t/:trackId` に 1 タップで到達できる。チラシ QR `/e/<eventId>` からは移行先トラックの名前付き一覧が出て、選んだトラックに到達できる。終了済みトラック・イベントには終了案内が出る。移行案内公開の直後に Firestore への書き込みが deny される
4. GCP プロジェクトの削除がスケジュールされる

### コマンド

```sh
# 1. 旧リポジトリ側: 移行案内の Hosting 先行デプロイ → 表示確認直後に全面 deny 版 Rules をデプロイ
firebase deploy --only hosting
# 移行案内の表示を確認した直後に実行
firebase deploy --only firestore:rules
# 2. 上記と全コミット完了後に移管（リポジトリ管理者で。gh repo transfer は存在しないため API を叩く）
gh api repos/tenhou-Ravenclaw/danmaku-slide/transfer -f new_owner=gdg-jp
# 3. アーカイブ
gh repo archive gdg-jp/danmaku-slide
```

### 回帰として固定すべきテスト

- なし（コード変更が最小の手順ステージ）。モノレポ側は既存テストが通ることのみ確認する

### 手動 E2E

1. 旧 URL `https://github.com/tenhou-Ravenclaw/danmaku-slide` がリダイレクトされることを確認
2. **ログアウトした端末（またはシークレットウィンドウのスマホ）で移行対象トラックの旧 QR を読む** → 旧投稿ページに移行案内が出て、リンクを 1 タップすると新 `/t/:trackId` の投稿ページが**ログインなしで**開き、投稿できることを確認
3. 複数トラックを持つ移行対象イベントのチラシ QR（`/e/<eventId>`）を読む → トラック名の一覧が表示され、選んだトラックの新しい投稿ページがログインなしで開くことを確認
4. 同じ端末で終了済みトラックの旧 QR を読む → 終了案内が表示され、ログイン画面に誘導されないことを確認
5. deny デプロイ後、旧投稿ページからの投稿がエラー表示になることを確認
6. `aizuchi.gdgs.jp` の全導線（投稿・overlay・stage・download）を最終確認
