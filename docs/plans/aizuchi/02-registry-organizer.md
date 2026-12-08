# Stage 02 — registry-organizer イベント・トラック台帳と運営 UI

## Context — 背景とリポジトリ状況

### なぜやるか

全体方針は [`00-overview.md`](00-overview.md)。**着手前に必ず読むこと。**

運営（チャプターメンバー）がイベントとトラックを作り、観客に配る QR / URL を得られるようにする。元実装（danmaku-slide）の `organizer.html` に相当する画面を、D1 台帳 + React Router の運営 UI として作り直す。元実装にあった「引き継ぎコード + operators」の権限機構は廃止し、チャプター所属ゲートで代替する（`00-overview.md` §1）。

### 依存と対象範囲

- **先行ステージ**: Stage 01（RP 認証と `apps/aizuchi` 骨格）
- **対象**: `apps/aizuchi/` のみ
- **本ステージで作らないもの**:
  - `AizuchiTrack` Durable Object・投稿の受付・`/ws`（Stage 03）。本ステージの「受付停止」UI はプレースホルダも置かない — トグルは Stage 03 で DO と一緒に足す
  - 投稿ページ `/t/:trackId` の実体（Stage 03）。本ステージでは URL と QR を表示するだけでよい（リンク先はまだ 404）
  - overlay / stage ページ（Stage 04）

### 読むべきもの

- [`00-overview.md`](00-overview.md) §3（データモデル）・§4（権限モデル）
- `apps/aizuchi/README.md` / `ARCHITECTURE.md`（Stage 01 の成果物）
- `apps/ost/app/routes/` と `apps/ost/migrations/` — D1 台帳（events）+ 運営 UI の構成の手本
- `apps/screen/app/routes/home.tsx` と stages 周り — 一覧 + 詳細 + トークン付き出力 URL を運営に見せる UI の手本
- 元実装 `danmaku-slide/public/lib/organizer.mjs` — 画面の意味論（イベント→トラック→QR）。コードは移植しない（Firestore 前提のため）。名前 40 文字上限はここから引き継ぐ

### 再利用する既存実装（書き直さない）

- `@gdgjp/design-system` の `Card` / `EmptyState` / `PageHeader` / `Button` / `Stack` / `Heading` / `Text` / `Toaster` — 画面部品はすべてここから
- QR 表示: **`apps/tinyurl` が `qrcode.react` で QR 生成を実装済み**（`apps/tinyurl/package.json` の依存）。同じライブラリ・同じ使い方に合わせる（`apps/live-checkin` の `jsqr` は読み取り用なので対象外）
- `apps/aizuchi/app/features/auth/access.server.ts` の `requireUserWithChapter`（Stage 01 成果物）

---

## Design — 設計

### 1. D1 マイグレーション（`migrations/0002_registry.sql`）

```sql
CREATE TABLE events (
  id TEXT PRIMARY KEY,              -- crypto.randomUUID()（ost と同じ）
  name TEXT NOT NULL,               -- 運営 UI で 40 文字上限を強制
  held_on TEXT NOT NULL,            -- 'YYYY-MM-DD'
  created_by_user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE tracks (
  id TEXT PRIMARY KEY,              -- crypto.randomUUID()。DO 名・QR URL・公開 URL に使う
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,               -- 40 文字上限
  view_token TEXT NOT NULL,         -- overlay / stage 閲覧用。crypto.getRandomValues 由来の URL-safe 文字列
  created_at INTEGER NOT NULL
);
CREATE INDEX tracks_event_idx ON tracks (event_id);
```

- `id` は `crypto.randomUUID()`（ost の ID 生成と同じ。`apps/ost/workers/ost-board.ts` 参照）。トラック URL の推測を防ぐ程度のエントロピーがあればよい
- `stopped`（受付停止）はここに**持たせない**。進行中の状態は DO 側が正本（`00-overview.md` §3）

### 2. feature 構成（`app/features/registry/`）

- `registry.server.ts` — D1 への CRUD（イベント作成・一覧・削除、トラック作成・名前変更・削除、`view_token` 再発行）。純粋な SQL ラッパに徹し、認可は呼び出し側ルートの `requireUserWithChapter` が担う
- `registry.server.test.ts` — miniflare の D1 でユニットテスト
- `urls.ts` — トラックから各 URL を組む純粋関数: 投稿 `/t/:trackId`、overlay `/overlay/:trackId/:token`、stage `/stage/:trackId/:token`。**Stage 03〜04 はこの関数が返す URL 形式を契約として実装する**

### 3. ルートと画面

| パス | ファイル | 内容 |
|---|---|---|
| `/` | `routes/events/home.tsx`（Stage 01 の空状態を置き換え） | イベント一覧（全件、開催日降順）+ 作成フォーム（name ≤40、held_on）。`requireUserWithChapter` |
| `/events/:eventId` | `routes/events/detail.tsx` | トラック一覧 + トラック作成（name ≤40）。各トラックに投稿 URL の QR・URL コピー・stage URL コピー・`view_token` 再発行・削除。`requireUserWithChapter` |

- イベントは全チャプターメンバーに全件見せる（`00-overview.md` §4。mc / screen と同じ構え）
- 削除は confirm ダイアログ必須。イベント削除はトラックごと消える旨を明示（本ステージでは `ON DELETE CASCADE` でよい。Stage 03 で DO が増えたら、イベント・トラックに `deleting` を立てて新規作成と照合を遮断してから、子トラック ID を確保して各 DO を `purge` する手順に差し替える — Stage 03 Design §3）
- `view_token` 再発行の意味（古い overlay URL が無効になる）を UI 上の説明文に書く。Stage 03 以降、再発行は既存 WS 接続の切断も伴うが、その配線は Stage 03 の担当

### 4. バリデーション

- `name` は trim 後 1〜40 文字。空・41 文字以上は action がエラーを返しトーストで表示
- `held_on` は `YYYY-MM-DD` 形式のみ

### 制約

- **DO・WebSocket・公開ページを先取りしない**: `/t/:trackId` へのリンクと QR は表示するが、ルート実体は Stage 03 の担当。理由: 本ステージを D1 とフォームだけで検証可能に保つため
- **`view_token` を運営画面の表示 URL やフォーム値に露出させない**: 運営画面では「コピー」ボタンで渡す。理由: overlay / stage URL 自体がトークンを含む設計なので、それ以外の経路（運営画面のアドレスバー・履歴・画面共有）にまでトークンを広げない
- **`schema.sql` は `migrate:local` で再生成する**（手編集禁止）
- **アーキテクチャテストの allowlist をむやみに増やさない**: 400 行上限に収まるようフォームと一覧をコンポーネント分割する

---

## Files to touch — 変更ファイル

### `apps/aizuchi/`

- `migrations/0002_registry.sql`（新規）、`schema.sql`（再生成）
- `app/features/registry/{registry.server.ts,registry.server.test.ts,urls.ts,urls.test.ts}`（新規）
- `app/routes/events/home.tsx`（置き換え）、`app/routes/events/detail.tsx`（新規）とフォーム・QR 表示用コンポーネント（`app/features/registry/` 配下に併置、新規）
- `app/routes.ts`（`/events/:eventId` 追加）
- `tests/architecture/__snapshots__/route-urls.test.ts.snap`（公開ルート集合の更新）
- `README.md` / `ARCHITECTURE.md`（registry feature の追記）
- QR ライブラリを足す場合のみ `package.json` + `pnpm-lock.yaml`

---

## Verification — 完了条件と検証

### 完了条件

1. チャプターメンバーでログインし、イベント作成 → トラック作成 → トラックの投稿 URL QR が画面に出る
2. 別のチャプターメンバーでログインしても同じイベントが見え、編集できる
3. 41 文字の名前・不正な日付が拒否され、エラーがトーストで出る
4. `view_token` 再発行で overlay / stage URL の文字列が変わる

### コマンド

```sh
pnpm --filter @gdgjp/aizuchi migrate:local
pnpm --filter @gdgjp/aizuchi typecheck
pnpm --filter @gdgjp/aizuchi test
pnpm --filter @gdgjp/aizuchi build
pnpm --filter @gdgjp/aizuchi test:e2e
node scripts/check-ui-conventions.mjs --app apps/aizuchi
pnpm ci:quick
```

### 回帰として固定すべきテスト

- **`registry.server.test.ts`**: イベント削除でトラックが残らない（CASCADE。残ると DO 名だけが生きて幽霊トラックになる）
- **`urls.test.ts`**: 3 種の URL 形式の固定（Stage 03〜04 との契約。形式が変わると印刷済み QR が死ぬ）
- **`view_token` 再発行後、旧トークンで組んだ URL が一致しない**こと
- **e2e**: チャプター未所属ユーザーが `/events/:eventId` に到達できない

### 手動 E2E

1. `pnpm --filter @gdgjp/aizuchi dev` → `/dev/login?as=organizer1&chapter=1:tokyo:organizer&return_to=/`
2. イベント「DevFest Tokyo 2026」（held_on 任意）を作成 → 詳細へ
3. トラック「Track A」を作成 → QR が表示され、スマホで読むと `http://localhost:5194/t/<UUID>` が開く（この時点では 404 でよい）
4. `view_token` を再発行し、stage URL のコピー内容が変わることを確認
5. 別ユーザー `/dev/login?as=organizer2&chapter=2:osaka:organizer` で同じイベントが見え、トラックを追加できる
