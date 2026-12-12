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
- 本番 D1 `gdgjp-live-translate-db`（APAC）は作成済みで、`wrangler.toml` の `database_id` は実 ID です。`live-translate` は `DEPLOY_TARGETS`・`.github/workflows/deploy.yml`・`RELYING_PARTY_APPS` に登録され、`main` へのマージで本番へデプロイされ、migration も適用されます。
- 本番で動かすには、人間が次の secret を設定します。
  1. `gdgjp-live-translate` へ `RP_SESSION_SECRET`, `IDP_CLIENT_SECRET`, `GEMINI_API_KEY` を `wrangler secret put` で登録する。
  2. `gdgjp-accounts` へ同一の `LIVE_TRANSLATE_CLIENT_SECRET` を登録し、`https://accounts.gdgs.jp/admin/seed-clients` を実行する。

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
