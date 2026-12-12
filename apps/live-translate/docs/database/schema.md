# D1 データベーススキーマ

`apps/live-translate` の Cloudflare D1（`DB` / `gdgjp-live-translate-db`）は、**`@gdgjp/gdg-lib` の Relying Party 認証セッション管理に必要な最小限の 2 テーブルのみ**を保持します。

文字起こしおよび翻訳字幕のログは仕様上永続化対象外（Non-Goal）であり、ブラウザのメモリ上（最大 200 件）にのみ保持されます。

## テーブル一覧（`migrations/0001_init.sql`）

1. **`user`**
   - OIDC 連携用のローカルユーザー識別子リンクおよび表示キャッシュ（`id`, `email`, `name`, `image`, `oidc_issuer`, `oidc_subject`, `created_at`, `updated_at`）。
   - 認可判定（`organizer` / `isAdmin`）には使用せず、毎回 `ACCOUNTS` Service Binding からライブクレームを取得します。
2. **`oidc_session`**
   - RP 側のサーバーサイド OAuth/OIDC トークン管理テーブル（`id`, `user_id`, `issuer`, `subject`, `access_token`, `refresh_token`, `id_token`, `access_token_expires_at`, `expires_at`）。

## マイグレーション運用

- スキーマ定義の編集は必ず `migrations/NNNN_snake_case.sql` に新規ファイルを追加して行います。
- `schema.sql` は自動生成ファイルであり手編集禁止です（`pnpm lint` の `check-app-conventions` が整合性を検証します）。
- 更新コマンド：
  ```sh
  pnpm --filter @gdgjp/live-translate migrate:local
  ```
