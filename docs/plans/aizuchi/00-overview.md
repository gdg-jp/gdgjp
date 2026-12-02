# aizuchi.gdgs.jp — Aizuchi（スライド弾幕）移植 全体方針

**Status:** ドラフト（2026-11-22 起草、レビュー待ち）
**Related:** 元実装 [`danmaku-slide`](https://github.com/tenhou-Ravenclaw/danmaku-slide)（移管前 URL。Stage 06 で gdg-jp org 配下へ移管・アーカイブ）、[`docs/plans/meet/00-overview.md`](../meet/00-overview.md)（計画書構成の手本）、`apps/ost/workers/ost-board.ts`（per-slug Durable Object + hibernatable WebSocket の手本）、`apps/roulette/`（最小 RP アプリの手本）、`apps/screen/`（OBS 向けトークン付き出力 URL の手本）

本書は人間向けの全体地図であり、`plan-creator` の見出し契約の対象外である。各ステージファイル（`01`〜`06`）は本書の用語・データモデル・権限・制約を前提にする。**各ステージに着手する前に、必ず本書を最初に読むこと。**

---

## 0. 結論

Aizuchi は、登壇中のスライドの上に客席からのコメント（弾幕）を重ねて流すツールである。観客は QR を読んでコメントを送るだけ、登壇者は透過ウィンドウ（Electron シェル）をスライドに重ねて弾幕を見る。GDGoC Japan DevFest Hackathon 2026 提出作品として Firebase Hosting + Cloud Firestore（サーバレス、Security Rules が契約）で実装された。

これを GDG Japan の**運営サービス**として継続利用するため、gdgjp の流儀で `apps/aizuchi/`（`@gdgjp/aizuchi`、`https://aizuchi.gdgs.jp`）を新規実装する。

- リアルタイム配信: Firestore 購読 → **トラックごとの Durable Object + hibernatable WebSocket**（`apps/ost` の `OstBoard` と同型）
- 運営認証: Google サインイン + 引き継ぎコード → **GDG Accounts relying party + チャプター所属ゲート**（全運営ツール共通パターン）
- 観客の投稿ページ: ログイン不要の公開ページ（匿名認証も廃止。投稿者識別は Cookie）
- デスクトップシェル: `apps/aizuchi/desktop/` に移植（**pnpm workspace 外**）、バイナリはモノレポの GitHub Releases で配布
- 元リポジトリ `danmaku-slide` は gdg-jp org へ移管して**アーカイブ**（ハッカソン提出物として履歴ごと保存。モノレポには入れない）

Firestore Security Rules に寄せていた整合性ロジック（レート制限、文字数上限、受付停止）は Durable Object 内のサーバーコードに移る。

---

## 1. 決定事項

利用者との合意により確定した仕様は以下のとおりである。

| 項目 | 決定 |
|---|---|
| アプリ名 / URL / Worker | Aizuchi / `https://aizuchi.gdgs.jp` / `apps/aizuchi/`（`@gdgjp/aizuchi`）、Worker 名 `gdgjp-aizuchi`、Accounts client ID `aizuchi` |
| イベント・トラックを管理できる人 | いずれかのチャプターに `status='active'` で所属するメンバー全員。元実装の「引き継ぎコード + operators」機構は廃止（チャプターゲートが代替） |
| 観客の投稿 | ログイン不要・インストール不要。投稿者識別は端末 Cookie（ランダム ID）。Firebase の匿名認証に相当する仕組みは持たない |
| 投稿の制限（元実装の値を引き継ぐ） | 1 コメント最大 **60 文字**、同一投稿者は **2 秒に 1 回**、トラックごとに受付停止フラグ（`stopped`）。同時表示弾幕は overlay 側で最大 **30 本** |
| overlay / stage ページ | トラックごとの**閲覧トークン付き URL**（`apps/screen` の OBS 出力ページと同じ方式）。観客が overlay を開いて二重表示する事故と、会場外からの購読接続を避ける |
| デスクトップシェルの置き場 | `apps/aizuchi/desktop/`。ただし pnpm workspace glob（`apps/*`）に入らない 1 階層深い位置なので、Electron（約 250MB）は全開発者の `pnpm install` に乗らない。CI のリリースジョブだけが個別に install してビルドする |
| バイナリ配布 | モノレポの GitHub Releases。タグ接頭辞 `aizuchi-shell/v*`（例 `aizuchi-shell/v1.0.0`）で他アプリと区別。git にバイナリは入れない。アプリ内の配布リンクは 302 リダイレクトルート経由（元実装の `/app.html` 方式を踏襲） |
| コード署名 | **当面先送り**。無署名のまま配布し、回避手順 — macOS は **`xattr -cr <app>`**（Sequoia 以降「右クリック→開く」は効かない。元実装 pack-app.mjs の注記どおり）、Windows は SmartScreen「詳細情報→実行」— をダウンロード画面と README に明記する。不満が出たら Apple Developer Program（$99/年）の org 契約を検討 |
| Chrome 拡張（貼り方の一つだった） | **廃止**。移植しない。透過ウィンドウ方式（デスクトップシェル）とブラウザ内合成方式で代替できるため。元リポジトリのアーカイブに残るのみ |
| 元リポジトリ | gdg-jp org へ移管（`gh api repos/…/transfer` または Web UI。`gh repo transfer` サブコマンドは無い）し、アーカイブ設定。README に移管先（本モノレポ）への案内を 1 行追記してからアーカイブする |
| 切り替え | `apps/aizuchi` が本番で動くまで Firebase 版（`df-hackathon-2026.web.app`）を並行稼働。切り替え後に Firebase プロジェクトを停止 |

---

## 2. 全体構成図

```
[観客のスマホ]                       [登壇者の画面]
   │ POST /t/:trackId (投稿)            │ 透過シェル or ブラウザが
   ▼                                    │ overlay ページを表示
[apps/aizuchi (gdgjp-aizuchi / aizuchi.gdgs.jp)]
   │  React Router v7 SSR               ▲ WS /ws?track=…&token=…
   │  D1: gdgjp-aizuchi-db              │ (hibernatable WebSocket, push-only)
   │   └ イベント・トラックの台帳 + RP 認証テーブル
   │
   ├── Durable Object: AizuchiTrack（トラックごとに 1 つ、DO 内 SQLite）
   │     └ コメント・投稿者レート制限・受付停止の正本
   │
   └── service binding ──▶ [apps/accounts (gdgjp-accounts)]（OIDC・チャプター所属）

[GitHub Releases (gdg-jp/gdgjp, タグ aizuchi-shell/v*)]
   ▲ CI リリースジョブ（macOS ランナーで mac/Windows クロスビルド）
[apps/aizuchi/desktop/ (Electron 透過シェル, workspace 外)]
```

ost と同じく、**投稿はルート action → DO への RPC、WebSocket は push 専用**とする。観客の端末は WebSocket を張らない（投稿して終わり）。WebSocket を張るのは overlay / stage ページだけなので、同時接続数はトラックあたり数本に収まる。

---

## 3. データモデル概要

### D1（`gdgjp-aizuchi-db`）— 台帳と認証

| テーブル | 導入ステージ | 役割 | 主な列 |
|---|---|---|---|
| `user` / `oidc_session` | Stage 01 | gdg-lib RP 認証の正準スキーマ（`apps/roulette/migrations/0001_init.sql` のコピー） | — |
| `events` | Stage 02 | イベントの台帳 | `id`, `name`（≤40 文字）, `held_on`, `created_by_user_id`, `created_at` |
| `tracks` | Stage 02 | トラックの台帳 | `id`（`crypto.randomUUID()`。DO 名と QR URL に使う）, `event_id`, `name`（≤40 文字）, `view_token`（overlay/stage 用）, `created_at` |

`trackId` は会場の「Track A」そのもので当日固定。だから QR を印刷物に載せられ、登壇者が交代しても貼り替え不要——この性質は元実装から引き継ぐ。

### Durable Object `AizuchiTrack`（トラックごと、DO 内 SQLite）— 進行中の状態

| テーブル | 役割 | 主な列 |
|---|---|---|
| `comments` | コメント本体 | `id`, `text`, `created_at` |
| `posters` | 投稿者ごとのレート制限 | `poster_id`（Cookie のランダム ID）, `last_post_at` |
| `track_state` | 受付停止フラグ（`id=1` 固定） | `stopped` |

受付の可否（`stopped`）は進行中の状態なので DO 側に置く。D1 の `tracks` は「存在と名前とトークン」の台帳に徹する（ost の「registry は D1、進行データは DO」と同じ分担）。

---

## 4. 権限モデル

| 操作 | 対象ページ / API | 許可される主体 | 備考 |
|---|---|---|---|
| イベント・トラックの作成・編集・削除、受付停止、トークン再発行 | `/`（運営トップ）, `/events/*` | チャプターに `status='active'` で所属するユーザー全員 | 未所属者は `/no-chapter` へ。イベントは運営ツールとして全チャプターメンバーに全件見せる（mc / screen と同じ構え） |
| コメント投稿 | `POST /t/:trackId` | 誰でも（ログイン不要） | DO が文字数・レート制限・`stopped` を強制 |
| 投稿ページ閲覧 | `/t/:trackId` | 誰でも | QR の行き先 |
| overlay / stage 閲覧・WS 購読 | `/overlay/:trackId/:token`, `/stage/:trackId/:token`, `/ws` | `view_token` 一致 | トークン不一致は `404` |
| シェルのダウンロード | `/download/:os` | 誰でも | GitHub Releases へ 302 |

---

## 5. ステージと依存グラフ

```
Stage 01 (workspace-scaffold)
   └──▶ Stage 02 (registry-organizer) ──▶ Stage 03 (track-do-post)
                                              └──▶ Stage 04 (danmaku-stage-overlay)
                                                       └──▶ Stage 05 (desktop-shell-release)
                                                                └──▶ Stage 06 (cutover-archive)
```

- 基本は直列。例外として、Stage 05 のシェル改修（接続先 ORIGIN の差し替え）は Stage 04 完了前に着手できるが、実機検証は Stage 04 の overlay が本番で動いてからになる。

| Stage | ファイル | 概要 | 主な観測ポイント |
|---|---|---|---|
| **01** | [`01-workspace-scaffold.md`](01-workspace-scaffold.md) | `apps/aizuchi` 骨格、RP 認証、Accounts `aizuchi` クライアント登録、CI/Deploy 配線 | dev login でトップ表示、未所属で `/no-chapter` |
| **02** | [`02-registry-organizer.md`](02-registry-organizer.md) | `events` / `tracks` テーブル、運営 UI（作成・一覧・QR 表示） | チャプターメンバーがイベントとトラックを作り QR を表示できる |
| **03** | [`03-track-do-post.md`](03-track-do-post.md) | `AizuchiTrack` DO、`/ws`、投稿ページ、レート制限・受付停止 | スマホから投稿 → WS 購読クライアントに届く、2 秒制限・61 文字拒否 |
| **04** | [`04-danmaku-stage-overlay.md`](04-danmaku-stage-overlay.md) | 弾幕描画の移植、overlay / stage ページ（トークン付き） | 透過背景の overlay で弾幕が流れる、同時 30 本上限 |
| **05** | [`05-desktop-shell-release.md`](05-desktop-shell-release.md) | `desktop/` 移植、リリース CI、`/download/:os` | タグ push で Releases にバイナリ、シェルが本番 overlay を表示 |
| **06** | [`06-cutover-archive.md`](06-cutover-archive.md) | 本番切り替え、Firebase 停止、元リポジトリ移管・アーカイブ | QR の行き先が `aizuchi.gdgs.jp`、元リポジトリが archived |

---

## 6. 利用者が行う Cloudflare・GitHub の準備

1. **Cloudflare リソース作成（`apps/aizuchi`）**: D1 データベース `gdgjp-aizuchi-db` を作成し `database_id` を `wrangler.toml` に記入。Durable Objects は Workers Paid プランで利用可（アカウントは既に Paid）。ドメインは `[[routes]] custom_domain = true`（meet / screen と同じ形式）にして deploy 時に DNS レコードごと作らせる — ost 形式の `pattern + zone_name` はルート接続のみで **DNS レコードは自動作成されない**
2. **Secrets 登録**: `apps/aizuchi`（`gdgjp-aizuchi`）に `RP_SESSION_SECRET`、`IDP_CLIENT_SECRET`。`apps/accounts`（`gdgjp-accounts`）に `AIZUCHI_CLIENT_SECRET`（`IDP_CLIENT_SECRET` と同一値）
3. **OAuth クライアント登録**: accounts デプロイ後、管理者で `https://accounts.gdgs.jp/admin/seed-clients` を実行して `aizuchi` クライアントをシード
4. **GitHub**（Stage 05〜06）: リリース CI 用に特別な secret は不要（`GITHUB_TOKEN` の `contents: write` で Releases に書ける）。元リポジトリの org 移管はリポジトリ管理者権限で `gh api repos/…/transfer`（または Web UI）

---

## 7. リスクと未確認事項

| 項目 | 現状とリスク | 確認タイミング / 緩和策 |
|---|---|---|
| **無署名バイナリの初回起動 UX** | macOS Gatekeeper（「壊れているため開けません」）/ Windows SmartScreen の警告。登壇直前の人には厳しい | ダウンロード画面と README に回避手順（macOS: `xattr -cr <app>`、Windows: 詳細情報→実行）をスクリーンショット付きで明記。シェルは薄いガワで更新がほぼ無いため痛みは初回だけ。不満が出たら署名を再検討（§1） |
| **WebSocket の接続上限・切断** | DO の hibernatable WebSocket は接続数に余裕があるが、会場 Wi-Fi の瞬断で overlay が切れ得る | overlay 側に自動再接続（指数バックオフ）を実装し、再接続時は直近コメントの再送はしない（弾幕は流れ物なので取りこぼし許容）。Stage 04 で実装 |
| **投稿のなりすまし・連投** | Cookie を消せばレート制限を回避できる（元実装の匿名認証 + Rules でも本質は同じ） | 2 秒制限 + 60 文字 + `stopped` で実害を抑える現行水準を維持。IP ベース制限や NG ワードは将来の拡張（§8） |
| **公開モノレポの Releases にバイナリが載る** | gdgjp は public。Releases はそのまま公開ダウンロードになる | 意図どおり（配布が目的）。タグ接頭辞 `aizuchi-shell/v*` で他アプリのリリース運用と衝突しないことを Stage 05 で CI のタグフィルタとして固定 |
| **ハッカソン提出物の URL が変わる** | 元リポジトリ移管で `tenhou/danmaku-slide` の URL が変わる（GitHub はリダイレクトを張るが恒久保証はない） | 審査は終了済みのため影響は軽微。移管前に README へ移管先を明記（Stage 06） |

---

## 8. 将来の拡張（最初の版の対象外）

- **コード署名と公証**: Apple Developer Program の org 契約 + notarization、Windows の署名
- **NG ワードフィルタ・運営によるコメント削除**: DO 内で素直に書ける構造にはなっている（`comments` を DO に持つ理由の一つ）
- **IP / ASN ベースのレート制限**: 荒らしが実際に起きたら
- **Chrome 拡張の復活**: デスクトップアプリを入れられない環境（管理された PC）での需要が顕在化したら
