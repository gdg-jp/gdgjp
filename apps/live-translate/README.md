# translate.gdgs.jp

GDG Japan のイベント・勉強会・オンライン視聴向けのリアルタイム音声翻訳字幕アプリです。デスクトップ Chromium（Google Chrome / Microsoft Edge）でマイク音声またはブラウザ他タブ音声を取得し、`gemini-4-live-translate`（Gemini Live API）へ低遅延でストリーミング送信して字幕表示を行います。

詳細な仕様・フロー・ADR は [`docs/README.md`](docs/README.md) を参照してください。

## 構成と Cloudflare バインディング

React Router v7 SSR on Cloudflare Workers（Worker 名 `gdgjp-live-translate`、本番ホスト `translate.gdgs.jp`）。

- **D1 (`DB` / `gdgjp-live-translate-db`)**: Relying-party 認証テーブル（`"user"`, `oidc_session`）のみ。字幕ログは永続保存しない。
- **Service binding (`ACCOUNTS` → `gdgjp-accounts`)**: GDG Accounts OIDC 認証・チャプター／ロール（`organizer` / `member`）取得。
- **Environment / Secrets**: `GEMINI_API_KEY`（Secret）、`GEMINI_LIVE_TRANSLATE_MODEL`（既定値 `gemini-4-live-translate`）、`RP_SESSION_SECRET`、`IDP_CLIENT_SECRET`。

## ローカル開発

```sh
cp apps/live-translate/.dev.vars.example apps/live-translate/.dev.vars
pnpm --filter @gdgjp/live-translate migrate:local
pnpm --filter @gdgjp/live-translate dev     # http://localhost:5194
pnpm --filter @gdgjp/live-translate test
pnpm --filter @gdgjp/live-translate test:e2e
```

ローカル開発では `/dev/login` で擬似サインインできます（`APP_URL` が loopback 以外の本番では 404）。

- Organizer 権限での確認: `http://localhost:5194/dev/login?as=organizer1&chapter=1:tokyo:organizer&return_to=/`
- Member 権限（操作制限状態）の確認: `http://localhost:5194/dev/login?as=member1&chapter=1:tokyo:member&return_to=/`
- チャプター未所属の確認: `http://localhost:5194/dev/login?as=guest1&chapter=none&return_to=/no-chapter`
