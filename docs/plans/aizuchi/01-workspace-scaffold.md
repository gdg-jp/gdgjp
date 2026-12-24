# Stage 01 — workspace-scaffold apps/aizuchi ワークスペースの新設と RP 認証

## Context — 背景とリポジトリ状況

### なぜやるか

全体方針は [`00-overview.md`](00-overview.md) にある。**着手前に必ず読むこと。**

スライド弾幕ツール Aizuchi を gdgjp の運営サービスとして移植するため、新規アプリ `aizuchi.gdgs.jp`（ワークスペース `apps/aizuchi/`、パッケージ `@gdgjp/aizuchi`）の骨格を作る。このステージではドメイン機能（イベント・トラック・弾幕）は作らず、以下を完了させる。

1. `apps/roulette/` を手本に `apps/aizuchi/` ワークスペースを新設し、GDG Accounts の relying party としてサインイン・サインアウト・ローカル `dev login` が動く状態にする
2. チャプター所属必須の `requireUserWithChapter` を実装し、空の運営トップ（`/`）と `/no-chapter` を置く
3. `apps/accounts/` に RP クライアント `aizuchi` を登録する
4. モノレポの CI / Deploy / 隔離 E2E / Design Harness 登録ポイントと `docs/applications.md` を更新し、アーキテクチャテストを初日から配置する

本ステージの作業は `apps/meet` の Stage 01（[`../meet/01-workspace-scaffold.md`](../meet/01-workspace-scaffold.md)）とほぼ同一の手順である。**meet の計画を読み、諸元だけ本書の値に差し替えて進めてよい。** 差分は本書 Design に明記する。

### 依存と対象範囲

- **先行ステージ**: なし（起点ステージ）
- **対象**: `apps/aizuchi/`（新規）、`apps/accounts/`（`aizuchi` OAuth クライアント登録のみ）、モノレポ登録ファイル（`.github/`, `scripts/`, `docs/applications.md`, `pnpm-lock.yaml`）
- **本ステージで作らないもの（次ステージ以降の担当）**:
  - `events` / `tracks` テーブルと運営 UI（Stage 02）
  - `AizuchiTrack` Durable Object・`/ws`・投稿ページ（Stage 03）
  - overlay / stage ページと弾幕描画（Stage 04）
  - `desktop/` とリリース CI（Stage 05）

### 読むべきもの

- `CLAUDE.md`（リポジトリルート）— モノレポ全体の規約、`cf-typegen`、`migrate:local`
- `docs/software-architecture.md` — feature-first 配置規約
- [`../meet/01-workspace-scaffold.md`](../meet/01-workspace-scaffold.md) — 本ステージと同型の実施済み計画。「読むべきもの」「再利用する既存実装」「設計」の各節は本ステージにもそのまま当てはまる
- `apps/roulette/` 一式 — 最小 RP アプリの手本（コピー元）
- `apps/pr/tests/architecture/` — アーキテクチャテストの移植元
- `.github/scripts/changed-workspaces.mjs`, `.github/workflows/deploy.yml`, `scripts/run-isolated-e2e.mjs` — CI / Deploy / 隔離 E2E の登録（`.github/workflows/ci.yml` は `changed-workspaces.mjs` の matrix 駆動、`scripts/run-ci.mjs` は `apps/*/package.json` 走査のためアプリ単位の登録は不要）
- `scripts/staging/staging.mjs`, `scripts/staging/scrub.mjs`, `.github/scripts/ai-review-preview.mjs` — staging / プレビュー登録（`.github/scripts/staging.test.mjs`, `staging-secrets.test.mjs`, `ai-review-preview.test.mjs` で検証）

### 再利用する既存実装（書き直さない）

- **`apps/roulette/vite.config.ts` の `resolve.dedupe` + `optimizeDeps.include` + `environments` ブロック** — 無いとクライアントに React が二重に入りハイドレーションで落ちる。コメントごとコピーする
- **`apps/roulette/migrations/0001_init.sql` の `"user"` と `oidc_session`** — gdg-lib RP 認証の正準スキーマ。そのままコピーする
- **`apps/roulette/app/features/auth/{auth.server.ts,chapter.server.ts,access.server.ts,return-to.ts}`** — `cookiePrefix` を `"gdgjp-aizuchi"` に変更して再利用する
- **`apps/roulette/app/app.css`** — `scripts/check-ui-conventions.mjs` が検証する `@layer` 宣言・`@import` 順をそのまま維持する

---

## Design — 設計

### 1. ワークスペース諸元（meet Stage 01 からの差し替え表）

| 項目 | 値 |
|---|---|
| ディレクトリ / パッケージ名 | `apps/aizuchi/` / `@gdgjp/aizuchi` |
| Worker 名 | `gdgjp-aizuchi` |
| 本番ホスト | `aizuchi.gdgs.jp`（`[[routes]] pattern = "aizuchi.gdgs.jp", custom_domain = true`。meet / screen と同じ形式。DNS レコードも deploy 時に自動作成される） |
| D1 データベース | binding `DB`、名前 `gdgjp-aizuchi-db` |
| Service binding | `ACCOUNTS → gdgjp-accounts`（Stage 01 はこれのみ。Durable Object は Stage 03 で足す） |
| `[vars]` | `ENVIRONMENT = "production"`, `APP_URL = "https://aizuchi.gdgs.jp"`, `ACCOUNTS_URL` / `IDP_URL` = `"https://accounts.gdgs.jp"`, `IDP_CLIENT_ID = "aizuchi"` |
| Secrets（`.dev.vars.example`） | `RP_SESSION_SECRET`, `IDP_CLIENT_SECRET` |
| dev / CI E2E / inspector ポート | **`5196` / `6196` / `9296`**（`5193` は meet、`5194` は `qr` および `verify-apps` の `live-checkin`、`5195` は `live-translate` が使用済み。`live-translate` の `inspectorPort` は現状 `9294` のため `9295` との将来の衝突を避け `9296` とする） |
| cookie prefix | `gdgjp-aizuchi` |
| ブランド表記 / ナビゲーション | `Aizuchi` / `/`（「イベント一覧」） |

`package.json` / `wrangler.toml` / `vite.config.ts` / `playwright.config.ts` / `workers/app.ts` / `types/env.d.ts` / `.dev.vars.example` の作り方は meet Stage 01 Design §1 と同一（ポート・名前だけ差し替え）。

### 2. D1 スキーマ（`migrations/0001_init.sql`）

`apps/roulette/migrations/0001_init.sql` の `"user"` テーブル、`user_oidc_identity` 一意インデックス、`oidc_session` テーブル、`oidc_session_user_idx` **だけ**をコピーする。ドメインテーブル（`events`, `tracks`）は Stage 02 の担当なので含めない。

`pnpm --filter @gdgjp/aizuchi migrate:local` で `apps/aizuchi/schema.sql` を生成する。

### 3. 認証と画面骨格

- **`app/features/auth/`**: roulette と同一構成。`requireUserWithChapter`（運営ページ用）に加え、meet Stage 01 と同じ `requireUser` も実装しておく（Stage 02 以降で運営ページは `requireUserWithChapter` のみを使う想定だが、認証部品は meet と揃えて差分を無くす）
- **ルート一覧（`app/routes.ts`）**: meet Stage 01 Design §3 の表と同一構成（`/`, `/no-chapter`, `/signin`, `/api/auth/*`, `/auth/signout`, `/dev/login`）。`/` は `requireUserWithChapter` で守り、見出し「Aizuchi」と「まだイベントがありません」（`EmptyState`）を表示する。観客向け公開ルート（`/t/:trackId` 等）は Stage 03〜04 の担当
- **`app/layouts/AppLayout.tsx`**: `AppShell` + `GdgAccountMenu` + `ThemeToggle`。アイコン・UI 部品は `@gdgjp/design-system` から import する

### 4. アーキテクチャテストとドキュメント

meet Stage 01 Design §4 と同一: `apps/pr/tests/architecture/` の 4 本 + `files.ts` を allowlist 空でコピーし、`README.md`（アプリの目的・構成・ローカル開発手順）、`ARCHITECTURE.md`、`docs/applications.md` の `apps/` 一覧への 1 項目追加を行う。**アプリ一覧の更新先は `docs/applications.md` であり、ルート `CLAUDE.md` ではない**（ルート `CLAUDE.md` は `AGENTS.md` へのシンボリックリンクで、`apps/` 一覧を持たない）。README にはこの段階から「弾幕・トラック・DO は後続ステージで追加」と書いておく。

### 5. `apps/accounts` への RP クライアント `aizuchi` 登録

meet Stage 01 Design §5 と同一配線で、`MEET_*` に相当する 5 ファイルへ `AIZUCHI_*` を追加する。

| ファイル | 追加内容 |
|---|---|
| `apps/accounts/wrangler.toml` | `AIZUCHI_CLIENT_ID = "aizuchi"`、`AIZUCHI_REDIRECT_URLS = "https://aizuchi.gdgs.jp/api/auth/callback/gdgjp"` |
| `apps/accounts/.dev.vars.example` | `AIZUCHI_CLIENT_SECRET=""`、`AIZUCHI_CLIENT_ID=aizuchi`、`AIZUCHI_REDIRECT_URLS=http://localhost:5196/api/auth/callback/gdgjp` |
| `apps/accounts/types/env.d.ts` | `AIZUCHI_CLIENT_SECRET: string;` |
| `apps/accounts/app/features/oauth/seed-clients.server.ts` | `collectSpecs()` に `["Aizuchi", env.AIZUCHI_CLIENT_ID, env.AIZUCHI_CLIENT_SECRET, env.AIZUCHI_REDIRECT_URLS]` |
| `apps/accounts/app/features/oauth/rp-session.server.ts` | `firstPartyRpClientIds()` に `env.AIZUCHI_CLIENT_ID`（漏れるとログイン後の全リクエストが失敗する） |

変更後 `pnpm --filter @gdgjp/accounts cf-typegen` を実行する（生成物はコミットしない）。

### 6. モノレポ CI / Deploy / Staging / Preview 配線

現在の `main` では `.github/workflows/ci.yml`（Typecheck / Test / Build / E2E すべて `changed-workspaces.mjs` の出力・`matrix.app` 駆動）および `scripts/run-ci.mjs`（`apps/*/package.json` の自動走査と `classifyChanges([], { forceAll: true }).e2e` 駆動）にアプリ単位の登録は無い。以下の実在する登録先へ `aizuchi` を追加する。

1. `.github/scripts/changed-workspaces.mjs`（`CI_WORKSPACES` / `DEPLOY_TARGETS` / `GDG_LIB_DEPENDENTS` / `packages/design-system` 連動配列）
2. `.github/scripts/changed-workspaces.test.mjs`（期待値の更新）
3. `.github/workflows/deploy.yml`（`parallel` ステップへの `aizuchi` 追加）
4. `.github/scripts/workflows.test.mjs`（`cloudflareWorkspaces` への `aizuchi` 追加）
5. **`scripts/run-isolated-e2e.mjs` の `ports` 表に `aizuchi: [6196]` を追加する**。隔離 E2E ランナーはこの表からテスト用 `.dev.vars` と Accounts のコールバック URL を生成し、未登録のワークスペースをスキップするため、ここへの登録が無いと `pnpm test:e2e` にローカル認証設定が供給されない（`meet: [6193]` と同じ 1 行の形式）
6. `scripts/staging/staging.mjs` の `RELYING_PARTY_APPS` に `"aizuchi"` を追加する（`.github/scripts/staging.test.mjs` が全 `RELYING_PARTY_APPS` と `DEPLOY_TARGETS` の整合を検査）
7. `scripts/staging/scrub.mjs` の `RP_DATABASES` に `"gdgjp-aizuchi-db"` を追加する（`oidc_session` の scrub が自動適用される。ドメインテーブル `tracks.view_token` の分類は Stage 02 で `SCRUB["gdgjp-aizuchi-db"]` を追加する。検証は `.github/scripts/staging-secrets.test.mjs`）
8. `.github/scripts/ai-review-preview.mjs` の `PREVIEW_APPS` に `"aizuchi"` を追加する（`.github/scripts/ai-review-preview.test.mjs` が `playwright.config.ts` と `test:e2e` スクリプトの存在・引数転送を検査）

### 制約

- **ドメイン機能を先取りしない**: `events` / `tracks`（Stage 02）、Durable Object と公開ルート（Stage 03〜04）は本ステージでは作らない。理由: ステージ境界を保ち、本ステージを RP 骨格の検証だけで完結させるため
- **`apps/aizuchi/schema.sql` と `worker-configuration.d.ts` を手で編集しない**: `migrate:local` と `cf-typegen` の生成物であるため
- **`lucide-react` / `radix-ui` を直接 import しない**: `scripts/check-ui-conventions.mjs` が `legacy-import` として拒否するため、`@gdgjp/design-system` 経由に限定する
- **`pnpm-lock.yaml` を手で編集しない**: `pnpm install` の実行結果としてのみ更新する
- **手本アプリ（`apps/roulette/` 等）を改変しない**: `apps/accounts/` は `aizuchi` クライアント登録の 5 ファイルのみ編集する

---

## Files to touch — 変更ファイル

### `apps/aizuchi/`（すべて新規）

- `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `react-router.config.ts`, `playwright.config.ts`, `wrangler.toml`, `.dev.vars.example`
- `README.md`, `ARCHITECTURE.md`
- `workers/app.ts`, `types/env.d.ts`
- `migrations/0001_init.sql`, `schema.sql`（`migrate:local` により生成）
- `public/favicon.svg`
- `app/{root.tsx,entry.server.tsx,app.css,routes.ts}`
- `app/layouts/AppLayout.tsx`, `app/lib/use-hydrated.ts`
- `app/features/auth/{auth.server.ts,chapter.server.ts,access.server.ts,access.server.test.ts,return-to.ts}`
- `app/routes/{signin.tsx,api.auth.$.ts,auth.signout.ts,dev.login.ts}`, `app/routes/events/home.tsx`, `app/routes/auth/no-chapter.tsx`
- `tests/architecture/{files.ts,layering.test.ts,file-size.test.ts,test-colocation.test.ts,route-urls.test.ts}` + `__snapshots__/route-urls.test.ts.snap`
- `e2e/{global-setup.ts,auth.spec.ts}`

### `apps/accounts/`

- `wrangler.toml`, `.dev.vars.example`, `types/env.d.ts`
- `app/features/oauth/seed-clients.server.ts`, `app/features/oauth/rp-session.server.ts`

### モノレポ登録・ドキュメント

- `.github/scripts/changed-workspaces.mjs`, `.github/scripts/changed-workspaces.test.mjs`, `.github/scripts/workflows.test.mjs`
- `.github/workflows/deploy.yml`
- `scripts/run-isolated-e2e.mjs`（`ports` に `aizuchi: [6196]`）
- `scripts/staging/staging.mjs`（`RELYING_PARTY_APPS` に `"aizuchi"`）、`.github/scripts/staging.test.mjs`
- `scripts/staging/scrub.mjs`（`RP_DATABASES` に `"gdgjp-aizuchi-db"`）、`.github/scripts/staging-secrets.test.mjs`
- `.github/scripts/ai-review-preview.mjs`（`PREVIEW_APPS` に `"aizuchi"`）、`.github/scripts/ai-review-preview.test.mjs`
- `docs/applications.md`, `pnpm-lock.yaml`（`pnpm install` により更新）

---

## Verification — 完了条件と検証

### 完了条件

1. `pnpm --filter @gdgjp/aizuchi typecheck` / `test` / `build` / `cf-typegen` がすべて通る
2. `pnpm ci:quick`、`check-ui-conventions.mjs`、`check-design-harness.mjs` が違反ゼロで通る
3. ローカルで `/dev/login` によりサインインすると `/` に「Aizuchi」と空状態が表示される
4. チャプター未所属ユーザーが `/` にアクセスすると `/no-chapter` へリダイレクトされる
5. `apps/accounts` の `seedClients` 対象に `aizuchi`（`https://aizuchi.gdgs.jp/api/auth/callback/gdgjp`）が含まれる
6. リポジトリルートの `pnpm test:e2e --workspace @gdgjp/aizuchi`（隔離 E2E ランナー）が aizuchi をスキップせず、`e2e/auth.spec.ts` のログインまで通る

### コマンド

```sh
pnpm install
pnpm --filter @gdgjp/aizuchi migrate:local
pnpm --filter @gdgjp/aizuchi cf-typegen
pnpm --filter @gdgjp/aizuchi typecheck
pnpm --filter @gdgjp/aizuchi test
pnpm --filter @gdgjp/aizuchi build
pnpm --filter @gdgjp/aizuchi test:e2e
pnpm test:e2e --workspace @gdgjp/aizuchi
pnpm --filter @gdgjp/accounts cf-typegen
node scripts/check-ui-conventions.mjs --app apps/aizuchi
node --test .github/scripts/*.test.mjs
pnpm ci:quick
```

### 回帰として固定すべきテスト

- **`app/features/auth/access.server.test.ts`**: `requireUserWithChapter` がチャプター未所属を `/no-chapter` へ、未ログイン（401）を `/signin?return_to=...` へ送り、503 は飲み込まず再送出する
- **`e2e/auth.spec.ts`**: 未ログインの `/` → `/signin?return_to=%2F`、`/dev/login` でチャプターありログイン → 「Aizuchi」と空状態
- **`tests/architecture/route-urls.test.ts`**: Stage 01 の公開ルート集合をスナップショットで固定（後続ステージの公開ルート追加を意図的な差分にする）
- **`.github/scripts/changed-workspaces.test.mjs` & `workflows.test.mjs`**: `@gdgjp/aizuchi` / `aizuchi` の登録漏れ検知
- **`.github/scripts/staging.test.mjs`, `staging-secrets.test.mjs`, `ai-review-preview.test.mjs`**: `RELYING_PARTY_APPS`・`RP_DATABASES`・`PREVIEW_APPS` 登録の整合検知

### 手動 E2E

1. `cp apps/aizuchi/.dev.vars.example apps/aizuchi/.dev.vars` し、secrets を埋める
2. `pnpm --filter @gdgjp/aizuchi migrate:local` → `pnpm --filter @gdgjp/aizuchi dev`（`:5196`）
3. `http://localhost:5196/` → `/signin?return_to=%2F` へリダイレクトされることを確認
4. `http://localhost:5196/dev/login?as=organizer1&chapter=1:tokyo:organizer&return_to=/` → 「Aizuchi」と空状態
5. `http://localhost:5196/dev/login?as=guest1&chapter=none&return_to=/` → `/no-chapter` が表示される
