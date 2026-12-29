# aizuchi.gdgs.jp

GDG Japan のイベント登壇向けスライド弾幕ツール Aizuchi。チャプターメンバーが GDG Accounts でサインインしてイベント・トラックを管理し、観客のコメントをリアルタイムにスライド上へ流すための運営サービス。

移植計画（PR #192 / `plan/aizuchi` ブランチの `docs/plans/aizuchi/`）に沿って段階的に実装する。現在は Stage 01（ワークスペース骨格と RP 認証）のみ。

## 構成と Cloudflare バインディング

React Router v7 SSR on Cloudflare Workers（Worker 名 `gdgjp-aizuchi`、本番ホスト `aizuchi.gdgs.jp`）。

- **現在（Stage 01）**:
  - D1 (`DB` / `gdgjp-aizuchi-db`): Relying-party 認証テーブル（`"user"`, `oidc_session`）
  - Service binding (`ACCOUNTS` → `gdgjp-accounts`): GDG Accounts OIDC 認証
- **後続ステージで追加予定（弾幕・トラック・DO はまだ未実装）**:
  - Stage 02: `events` / `tracks` 台帳と運営 UI・QR 表示
  - Stage 03: `AizuchiTrack` Durable Object・`/ws`・観客の投稿ページ・CSV エクスポート
  - Stage 04: overlay / stage ページと弾幕描画・絵文字リアクション
  - Stage 05: `apps/aizuchi/desktop/` 透過ウィンドウシェルとリリース CI

## ローカル開発

```sh
cp apps/aizuchi/.dev.vars.example apps/aizuchi/.dev.vars   # RP_SESSION_SECRET / IDP_CLIENT_SECRET を埋める
pnpm --filter @gdgjp/aizuchi migrate:local
pnpm --filter @gdgjp/aizuchi dev                         # http://localhost:5196
pnpm --filter @gdgjp/aizuchi test
pnpm --filter @gdgjp/aizuchi test:e2e
```

ローカルでは Accounts 経由せずに `/dev/login` でサインインできる（本番では 404）。

- チャプター所属ユーザー: `http://localhost:5196/dev/login?as=organizer1&chapter=1:tokyo:organizer&return_to=/`
- チャプター未所属ユーザー: `http://localhost:5196/dev/login?as=guest1&chapter=none&return_to=/`（`/no-chapter` へリダイレクト）

## 本番デプロイ・運用手順

1. D1 データベース `gdgjp-aizuchi-db` を作成し、発行された `database_id` を `apps/aizuchi/wrangler.toml` に設定する。
2. 秘密情報を `wrangler secret put` で設定する（値を変えたら 3 のシードを再実行する）。
   - `gdgjp-aizuchi`: `RP_SESSION_SECRET`（`openssl rand -base64 48`）、`IDP_CLIENT_SECRET`
   - `gdgjp-accounts`: `AIZUCHI_CLIENT_SECRET`（上記 `IDP_CLIENT_SECRET` と同一値）
3. `apps/accounts` のデプロイ後、管理者が `https://accounts.gdgs.jp/admin/seed-clients` を実行して `aizuchi` クライアントを登録する。
4. `main` へのマージで GitHub Actions がビルド・デプロイ・リモートマイグレーションを実行する。
