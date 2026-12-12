# 運用ルール・開発フロー

## 1. ブランチ・コミット規約
- ブランチはフィーチャーブランチ（例: `feat/live-translate-p0`）で作業します。
- コミットメッセージはモノレポ規約に従い、パッケージスコープ付き Conventional Commits を使用します。
  - 例: `docs(live-translate): initialize app documentation`
  - 例: `feat(live-translate): implement P0 real-time subtitle translator`
  - 例: `test(live-translate): add unit and e2e tests`
- 意味のある作業区切りごとに、静的検証とテストを通したうえでローカルコミットを行います。

## 2. 本番デプロイガードレール
- **ユーザーからの明示的な指示がない限り、本番環境へのデプロイ（`wrangler deploy` や `pnpm deploy`）およびリモートへの `git push` を自動実行してはいけません。**
- `apps/live-translate/wrangler.toml` の `database_id` がプレースホルダ（`00000000-0000-0000-0000-000000000000`）の間は、本番自動デプロイによる `main` のデプロイ失敗を防ぐため、`.github/scripts/changed-workspaces.mjs`（`DEPLOY_TARGETS`）、`.github/workflows/deploy.yml`、および `scripts/staging/staging.mjs`（`RELYING_PARTY_APPS`）の本番デプロイ対象から `live-translate` を一時的に外しています（CI ビルド・ユニットテスト・E2E 検証は `CI_WORKSPACES` で常時有効）。
- 本番プロビジョニング時に人間が行う初回設定（および後続 PR での自動デプロイ有効化）：
  1. `wrangler d1 create gdgjp-live-translate-db` を実行し、`wrangler.toml` の `database_id` プレースホルダを実IDへ置換する。
  2. `gdgjp-live-translate` へ `RP_SESSION_SECRET`, `IDP_CLIENT_SECRET`, `GEMINI_API_KEY` を `wrangler secret put` で登録する。
  3. `gdgjp-accounts` へ同一の `LIVE_TRANSLATE_CLIENT_SECRET` を登録し、`https://accounts.gdgs.jp/admin/seed-clients` を実行する。
  4. 上記完了後、別 PR にて `DEPLOY_TARGETS` / `.github/workflows/deploy.yml` / `RELYING_PARTY_APPS` へ `live-translate` を登録して自動デプロイを有効化する。

## 3. 開発・検証コマンド

リポジトリルート（`gdgjp/`）から実行します（`pnpm` が PATH にない環境では `npx --yes pnpm@9.15.0` を使用）。

```sh
pnpm --filter @gdgjp/live-translate migrate:local
pnpm --filter @gdgjp/live-translate dev
pnpm --filter @gdgjp/live-translate typecheck
pnpm --filter @gdgjp/live-translate test
pnpm --filter @gdgjp/live-translate build
pnpm --filter @gdgjp/live-translate test:e2e
pnpm lint
node scripts/check-design-harness.mjs source apps/live-translate/app/**/*.tsx
```
