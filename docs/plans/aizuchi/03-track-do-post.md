# Stage 03 — track-do-post AizuchiTrack Durable Object と観客投稿ページ

## Context — 背景とリポジトリ状況

### なぜやるか

全体方針は [`00-overview.md`](00-overview.md)。**着手前に必ず読むこと。**

弾幕のリアルタイム配信の中核を作る。Firestore 購読の代わりに、トラックごとの Durable Object `AizuchiTrack` がコメントを保持し、hibernatable WebSocket で overlay / stage クライアントへ push する。観客はログイン不要の投稿ページ `/t/:trackId` からルート action 経由で投稿する（WebSocket は張らない）。元実装で Firestore Security Rules が強制していた制約 — 60 文字上限・2 秒レート制限・受付停止 — を DO 内のサーバーコードに移す。

### 依存と対象範囲

- **先行ステージ**: Stage 02（`tracks` 台帳と URL 契約 `app/features/registry/urls.ts`）
- **対象**: `apps/aizuchi/` のみ
- **本ステージで作らないもの**:
  - overlay / stage ページの画面と弾幕描画（Stage 04）。本ステージの WS 検証は `wscat` 等の生クライアントで行う
  - コメントの NG ワード処理・運営削除（将来の拡張。`00-overview.md` §8）

### 読むべきもの

- [`00-overview.md`](00-overview.md) §2（push-only の方針）・§3（DO 内 SQLite のテーブル）
- **`apps/ost/workers/ost-board.ts` と `ost-board-schema.ts`** — per-slug DO + DO 内 SQLite + hibernatable WebSocket + 「action → RPC、socket は push 専用」の完全な手本。本ステージはこれの縮小版である
- `apps/ost/workers/app.ts` — `/ws` の upgrade 振り分けと `run_worker_first = ["/ws"]`
- `apps/ost/wrangler.toml` — `[durable_objects]` と `[[migrations]] new_sqlite_classes` の書き方
- `apps/ost/app/features/board/protocol.ts` — クライアント/DO 間メッセージ型の置き場所と型の切り方
- 元実装 `danmaku-slide/public/lib/bus.mjs` — `MAX_TEXT = 60`、`COOLDOWN_MS`、エラー種別（`too-long` / `cooldown` / `stopped`）の意味論。移植するのは**意味論だけ**で、コード（Firestore 前提）は持ち込まない
- 元実装 `danmaku-slide/public/lib/poster.mjs` — 投稿ページの UX（残り文字数、エラー文言、送信後のクリア）

### 再利用する既存実装（書き直さない）

- **`apps/ost/workers/ost-board.ts` のパターン**: `DurableObject` 継承、`blockConcurrencyWhile` でのスキーマ適用、`snapshot()` 全量 push、`acceptWebSocket` によるハイバネーション対応。構造をそのまま踏襲する
- `app/features/registry/registry.server.ts`（Stage 02）— トラック存在確認と `view_token` 照合

---

## Design — 設計

### 1. protocol（`app/features/track/protocol.ts`）

```ts
export const MAX_TEXT = 60;          // 元実装 bus.mjs と同値
export const COOLDOWN_MS = 2000;

export type Comment = { id: string; text: string; createdAt: number };
export type TrackMessage =
  | { type: "hello"; stopped: boolean; recent: Comment[] }  // 接続時。直近 20 件（stage のフィード初期表示用）
  | { type: "comment"; comment: Comment }
  | { type: "stopped"; stopped: boolean };
export type PostResult =
  | { ok: true }
  | { ok: false; reason: "too-long" | "cooldown" | "stopped" | "empty" };
```

### 2. Durable Object `AizuchiTrack`（`workers/aizuchi-track.ts` + `workers/aizuchi-track-schema.ts`）

DO 名 = `trackId`（`env.AIZUCHI_TRACK.getByName(trackId)`）。DO 内 SQLite:

```sql
CREATE TABLE comments ( id TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL );
CREATE TABLE posters  ( poster_id TEXT PRIMARY KEY, last_post_at INTEGER NOT NULL );
CREATE TABLE track_state ( id INTEGER PRIMARY KEY CHECK (id = 1), stopped INTEGER NOT NULL DEFAULT 0 );
```

RPC メソッド:

- `post(posterId: string, text: string): PostResult` — trim → 空 / 61 文字以上 / `stopped` / `posters.last_post_at` から `COOLDOWN_MS` 未満、の順に拒否。通れば `comments` へ insert、`posters` を upsert、全 WS へ `{type:"comment"}` をブロードキャスト
- `setStopped(stopped: boolean): void` — `track_state` 更新 + `{type:"stopped"}` ブロードキャスト
- `getStopped(): boolean` — 運営 UI の表示用
- `purge(): void` — トラック削除時に全データ削除 + 全 WS クローズ（Stage 02 の削除 action から呼ぶ配線を本ステージで足す）

WebSocket:

- `fetch()` で upgrade を受け、`ctx.acceptWebSocket()`（hibernatable）。接続直後に `hello`（`stopped` + 直近 20 件）を送る
- socket は push 専用。クライアントからの受信メッセージは無視する（ost と同じ）
- コメントは DO に永続化するが、`hello` で送るのは直近 20 件だけ。弾幕は流れ物であり、全履歴の再生は仕様に含めない

### 3. Worker 配線（`workers/app.ts`, `wrangler.toml`）

- `wrangler.toml`: `[durable_objects] bindings = [{ name = "AIZUCHI_TRACK", class_name = "AizuchiTrack" }]`、`[[migrations]] tag = "v1", new_sqlite_classes = ["AizuchiTrack"]`、`[assets] run_worker_first = ["/ws"]`（ost と同じ理由コメント付き）
- `workers/app.ts`: `GET /ws?track=<trackId>&token=<view_token>` の upgrade を検出 → D1 で `trackId` の存在と `view_token` 一致を確認（不一致は `404`）→ `AIZUCHI_TRACK.getByName(trackId).fetch()` へ委譲

`view_token` の照合は WS 入口（Worker 側、D1 参照）で行い、DO は照合済みの接続だけを受ける。トークン再発行（Stage 02）時は registry の action から `purge` ではなく**全 WS クローズだけ**を行う RPC `closeAllSockets()` を呼び、古いトークンで張られた接続を落とす。

### 4. 投稿ページ（`/t/:trackId`）

- `routes/t/post.tsx` — 公開ページ（認証なし）。loader で D1 からトラック名を引き（無ければ `404`）、DO から `stopped` を取得して表示
- action: **まず D1 でトラックの存在を確認し、無ければ `404`**（loader だけに置くと、削除後も開きっぱなしの投稿ページや action 直叩きで投稿が通ってしまう。`purge` 済みの DO は ost 方式のコンストラクタがスキーマを再適用するため、`getByName` された瞬間に空の状態で蘇る — DO 側では「削除済み」を表現できない）→ `posterId` Cookie（無ければ `crypto.randomUUID()` を発行し httpOnly Cookie で設定、有効期限 1 日）→ `AIZUCHI_TRACK.post(posterId, text)` → `PostResult` をそのまま返す
- UX は元実装 `poster.mjs` を踏襲: 残り文字数カウンタ（`n / 60`）、エラー文言（「60文字を超えています。あと n 文字削ってください」「連投はできません。少し待ってください」「いまは受付を停止しています」）、送信成功で入力クリア
- スマホ前提のシンプルな 1 カラム。デザインシステムのトークンに従うが、`AppShell` / アカウントメニューは載せない（観客にサインイン導線を見せない）

### 5. 運営 UI への受付停止トグル（Stage 02 画面への追記)

- `routes/events/detail.tsx` のトラック行に「受付中 / 停止中」トグルを追加。action から `setStopped` RPC を呼ぶ。表示は `getStopped` を loader で引く

### 制約

- **観客側に WebSocket を張らない**: 投稿はルート action → RPC のみ。理由: 会場の数百台のスマホが WS を張ると接続管理が無意味に重くなる。push が要るのは表示側だけ
- **制限値（60 文字・2 秒・直近 20 件）を protocol.ts の定数以外に書かない**: UI のカウンタも DO の判定も同じ定数を import する。理由: 二重定義は必ずズレる
- **DO の SQLite スキーマ変更は `ensure…Schema` 関数の冪等な `CREATE TABLE IF NOT EXISTS` で行う**（ost 方式）。D1 の migrations とは仕組みが別であることを混同しない
- **overlay / stage の画面を先取りしない**: Stage 04 の担当。本ステージの WS は生クライアントで検証する

---

## Files to touch — 変更ファイル

### `apps/aizuchi/`

- `workers/aizuchi-track.ts`, `workers/aizuchi-track-schema.ts`（新規）
- `workers/app.ts`（`/ws` upgrade 振り分けを追加）
- `wrangler.toml`（durable_objects, migrations, run_worker_first）
- `types/env.d.ts`（`AIZUCHI_TRACK` binding）→ `cf-typegen` 再実行
- `app/features/track/{protocol.ts,protocol.test.ts,post.server.ts,post.server.test.ts,poster-cookie.server.ts}`（新規）
- `app/routes/t/post.tsx`（新規）+ 投稿フォームコンポーネント（`app/features/track/` 配下に併置）
- `app/routes/events/detail.tsx`（受付停止トグル追記）、`app/features/registry/registry.server.ts`（削除時 `purge` / トークン再発行時 `closeAllSockets` の配線）
- `app/routes.ts`（`/t/:trackId` 追加）、`tests/architecture/__snapshots__/route-urls.test.ts.snap`（更新）
- `README.md` / `ARCHITECTURE.md`（DO の責務と WS プロトコルの追記）

---

## Verification — 完了条件と検証

### 完了条件

1. スマホ（または別ブラウザ）から `/t/:trackId` で投稿すると、`/ws?track=…&token=…` を張った生クライアントに `{type:"comment"}` が届く
2. 61 文字・2 秒以内の連投・`stopped` 中の投稿がそれぞれの `reason` で拒否され、投稿ページに文言が出る
3. 受付停止トグルで、接続中のクライアントに `{type:"stopped"}` が届く
4. 不正な `token` での `/ws` が `404` になる
5. トラック削除後、その DO への投稿が `404` になり、接続中の WS が閉じる

### コマンド

```sh
pnpm --filter @gdgjp/aizuchi cf-typegen
pnpm --filter @gdgjp/aizuchi typecheck
pnpm --filter @gdgjp/aizuchi test
pnpm --filter @gdgjp/aizuchi build
pnpm --filter @gdgjp/aizuchi test:e2e
pnpm ci:quick
```

### 回帰として固定すべきテスト

- **`post.server.test.ts`（miniflare で DO を起動）**:
  - 60 文字ちょうどは通り 61 文字は `too-long`（境界）
  - 同一 `posterId` の 2 秒以内連投は `cooldown`、別 `posterId` は通る（**レート制限が投稿者単位であること** — トラック単位に誤実装すると会場全体で 2 秒に 1 件しか流れなくなる）
  - `stopped` 中は `stopped`、解除後に通る
  - **D1 からトラックを削除した後の投稿 action が `404` になる**（幽霊 DO への投稿経路を塞ぐ）
  - `hello` の `recent` が直近 20 件・古い順であること（DO の挙動なので、型定数しか持たない `protocol.test.ts` ではなくここで検証する）
- **e2e**: 投稿 → WS 受信の疎通（Playwright から生 WebSocket を張る）

### 手動 E2E

1. `pnpm --filter @gdgjp/aizuchi dev` → 運営でイベント・トラック作成（Stage 02 の手順）
2. `npx wscat -c "ws://localhost:5194/ws?track=<id>&token=<token>"` → `hello` が届く
3. 別ブラウザで `http://localhost:5194/t/<id>` → 「テスト」と投稿 → wscat に `comment` が届く
4. 連投して「連投はできません」、61 文字で「60文字を超えています」が出る
5. 運営画面で停止 → wscat に `stopped: true`、投稿ページに「受付を停止しています」
