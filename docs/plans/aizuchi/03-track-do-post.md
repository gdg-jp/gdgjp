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
export const REACTION_EMOJI = ["👏", "🎉", "😂", "😮", "❤️", "🤔"] as const;  // 固定セット。自由入力は認めない
export type ReactionEmoji = (typeof REACTION_EMOJI)[number];
export const REACTION_COOLDOWN_MS = 500;  // コメントの 2 秒制限とは独立

export type Comment = { id: string; text: string; createdAt: number };
export type TrackMessage =
  | { type: "hello"; stopped: boolean; recent: Comment[] }  // 接続時。直近 20 件（stage のフィード初期表示用）
  | { type: "comment"; comment: Comment }
  | { type: "reaction"; emoji: ReactionEmoji }
  | { type: "stopped"; stopped: boolean };
export type PostResult =
  | { ok: true }
  | { ok: false; reason: "too-long" | "cooldown" | "stopped" | "empty" };
export type ReactResult =
  | { ok: true }
  | { ok: false; reason: "cooldown" | "stopped" | "invalid-emoji" };
```

絵文字リアクションは CommentScreen 比較（`00-overview.md` §9）で取り込んだ機能である。流れ物に徹し、**永続化しない**（`comments` に入れず、`hello` にも含めない）。絵文字の判定は `REACTION_EMOJI` の値との文字列の厳密一致で行う。UI のボタンも同じ定数から生成するので、異体字セレクタの有無で食い違わない。

### 2. Durable Object `AizuchiTrack`（`workers/aizuchi-track.ts` + `workers/aizuchi-track-schema.ts`）

DO 名 = `trackId`（`env.AIZUCHI_TRACK.getByName(trackId)`）。DO 内 SQLite:

```sql
CREATE TABLE comments ( id TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL );
CREATE TABLE posters  ( poster_id TEXT PRIMARY KEY, last_post_at INTEGER NOT NULL DEFAULT 0, last_react_at INTEGER NOT NULL DEFAULT 0 );
CREATE TABLE track_state ( id INTEGER PRIMARY KEY CHECK (id = 1), stopped INTEGER NOT NULL DEFAULT 0, token_generation INTEGER NOT NULL DEFAULT 1, purged INTEGER NOT NULL DEFAULT 0 );
```

**`track_state` の初期化契約**: `track_state` は `id = 1` の 1 行だけを使う単一行テーブルだが、`CREATE TABLE` は行を作らない。コンストラクタの `blockConcurrencyWhile` でスキーマ適用の**直後に** `INSERT OR IGNORE INTO track_state (id) VALUES (1)` を実行し、どの RPC・どの WS 受理よりも先に既定値の行（`stopped = 0`, `token_generation = 1`, `purged = 0`）が必ず存在する状態にする。ハイバネーションからの復帰も新しいインスタンスのコンストラクタを通るため、同じ契約で守られる。`getStopped()`・世代比較（§3）・`purged` 判定は「行が無いかもしれない」分岐を持たず、常に `id = 1` の行を読む。

RPC メソッド:

- `post(posterId: string, text: string): PostResult` — trim → 空 / 61 文字以上 / `stopped` / `posters.last_post_at` から `COOLDOWN_MS` 未満、の順に拒否。通れば `comments` へ insert、`posters` を upsert、全 WS へ `{type:"comment"}` をブロードキャスト
- `react(posterId: string, emoji: string): ReactResult` — `REACTION_EMOJI` に無い値 / `stopped` / `posters.last_react_at` から `REACTION_COOLDOWN_MS` 未満、の順に拒否。通れば `posters.last_react_at` を upsert（ハイバネーション後もレート制限が残るよう SQLite に書く）し、全 WS へ `{type:"reaction"}` をブロードキャスト。**`comments` には insert しない**。レート制限はコメントと別枠で、`last_post_at` には触れない
- `dump(): Comment[]` — 全コメントを古い順で、一度に全件返す（上限は設けない。60 文字 × 高々数千件の規模）。運営 UI の CSV エクスポート用（`00-overview.md` §9.2）
- `setStopped(stopped: boolean): void` — `track_state` 更新 + `{type:"stopped"}` ブロードキャスト。停止中はコメントもリアクションも拒否する
- `getStopped(): boolean` — 運営 UI の表示用
- `purge(): void` — `comments` / `posters` を全削除し、`track_state.purged = 1` の tombstone を立て、全 WS をクローズする。purged 後の DO は以後の `post` / `react` を永続的に拒否し、upgrade も受理しない（詳細は §3）。**冪等**にする（未初期化・purge 済みの DO に呼んでも安全）。トラック削除とイベント削除の両方の action から呼ぶ（配線は §3）
- `rotateTokenGeneration(generation: number): void` — `view_token` 再発行時のトークン世代更新（§3）。`track_state.token_generation` を更新し、それより古い世代で受理済みの WS をすべて閉じる

WebSocket:

- `fetch()` で upgrade を受け、`ctx.acceptWebSocket()`（hibernatable）。接続直後に `hello`（`stopped` + 直近 20 件）を送る
- socket は push 専用。クライアントからの受信メッセージは無視する（ost と同じ）
- コメントは DO に永続化するが、`hello` で送るのは直近 20 件だけ。弾幕は流れ物であり、全履歴の再生は仕様に含めない

### 3. Worker 配線（`workers/app.ts`, `wrangler.toml`）

- `wrangler.toml`: `[durable_objects] bindings = [{ name = "AIZUCHI_TRACK", class_name = "AizuchiTrack" }]`、`[[migrations]] tag = "v1", new_sqlite_classes = ["AizuchiTrack"]`、`[assets] run_worker_first = ["/ws"]`（ost と同じ理由コメント付き）
- `workers/app.ts`: `GET /ws?track=<trackId>&token=<view_token>` の upgrade を検出 → D1 で `trackId` の存在と `view_token` 一致を確認（不一致は `404`）し、同じ行の `view_token_generation` を読む → `AIZUCHI_TRACK.getByName(trackId).fetch()` へ内部ヘッダ `X-Token-Generation` を付けて委譲

**トークン世代（`view_token` 再発行と WS 接続の競合対策）**: Worker での D1 照合と DO での接続受理は別処理なので、「旧トークンの照合後、DO が upgrade を受け取る前に再発行が完了する」競合では、照合済みの旧接続が切断対象から漏れ得る。これを防ぐため、トークンに世代番号を付け、世代の判定を single-threaded な DO 内に直列化する:

- **D1**: `migrations/0003_track_lifecycle.sql` で `tracks` に `view_token_generation INTEGER NOT NULL DEFAULT 1` を追加する（同じマイグレーションで削除用の `deleting` 列も足す — 後述）。再発行 action は `view_token` の差し替えと `view_token_generation = view_token_generation + 1` を**同一 UPDATE** で行い、そのあと DO の `rotateTokenGeneration(新世代)` を呼ぶ
- **DO の接続受理**（`fetch()`）: Worker が渡した世代 `g` を `track_state.token_generation`（現在世代。§2 の初期化契約により行は必ず存在し、ハイバネーション復帰後も安全に読める）と比較する。`g <` 現在世代なら受理せず即クローズ（照合済みの旧世代接続が世代更新後に到着するケース）。`g ==` 現在世代なら受理し、`serializeAttachment` で世代をソケットに刻む（ハイバネーション後も判定できるように）。`g >` 現在世代なら「D1 更新後・`rotateTokenGeneration` 失敗」の自己修復として現在世代を `g` に進め、古い世代のソケットを閉じてから受理する
- **`rotateTokenGeneration(generation)`**: 現在世代を更新し、attachment の世代がそれより古いソケットをすべて閉じる。世代更新・旧接続の切断・接続受理はすべて同一 DO 内のイベントとして直列化されるため、どの順で到着しても旧世代の接続は生き残らない
- 再発行 action が D1 更新後・DO 呼び出し前に失敗した場合は、旧接続がまだ生きている可能性を UI 文言どおりに扱えないので、action はエラーを返し再実行を促す（再実行は冪等: 世代がさらに進むだけ）

**削除時の DO purge 配線**（Stage 02 の削除 action に本ステージで足す）。素朴な「purge → D1 DELETE」には、(a) purge と行 DELETE のあいだに**照合済みの投稿 action や WS upgrade が DO に遅れて到着し、空の DO が書き戻し・再接続で蘇る**、(b) **イベント削除の進行中に新しいトラックが作られて消し漏れる**、という競合がある。これを塞ぐため、削除は **D1 で先に遮断 → DO を purge（tombstone）→ D1 行 DELETE** の 3 段で行う:

- **D1 側の遮断（`deleting` フラグ）**: `migrations/0003_track_lifecycle.sql` で `events` と `tracks` に `deleting INTEGER NOT NULL DEFAULT 0` を追加する。投稿 action の存在確認・`/ws` の照合・CSV の所属確認（§4・§5）はすべて `deleting = 0` の行だけを有効とみなし（`WHERE … AND deleting = 0`。以降、本書の「存在確認」はこの条件を含む）、トラック作成 action は親イベントの `deleting = 0` を `INSERT … SELECT` の同一文で検証して deleting 中の親には挿入されない形にする。フラグを立てた時点で、以後に始まる照合・新規作成はすべて遮断される
- **DO 側の遮断（tombstone）**: `purge()` は `track_state.purged = 1` を立てて残す（§2）。purged が立った DO は `post` / `react` を拒否し、`fetch()` の upgrade も受理せず即クローズするため、`deleting` を立てる**前に**照合を通過していた要求が遅れて到着しても書き戻されない。tombstone として `track_state` 1 行だけが永続的に残るが、空テーブルと同程度のサイズであり許容する
- **トラック削除**: (1) `UPDATE tracks SET deleting = 1 WHERE id = ?` → (2) `purge()` → (3) `tracks` 行 DELETE。どこで失敗しても行が残っているので削除をそのまま再実行でき、(1)(2) はともに冪等
- **イベント削除**: D1 の CASCADE は各トラック DO の `purge()` を呼ばないため、CASCADE に任せない。action は (1) `UPDATE events SET deleting = 1 WHERE id = ?` と `UPDATE tracks SET deleting = 1 WHERE event_id = ?` で新規トラック作成と全子への新規照合を遮断し、(2) `SELECT id FROM tracks WHERE event_id = ?` で**子トラック ID を確保**して、各子に対して「`purge()` → `tracks` 行 DELETE」をトラック削除と同じ順で繰り返し、(3) 全子が消えてから `events` 行を DELETE する。途中で purge が失敗したら action はエラーを返す。残った子は D1 に行が残っているので、削除の再実行で続きから消せる（`deleting` 更新と `purge` は冪等なので二重実行も安全）

### 4. 投稿ページ（`/t/:trackId`）

- `routes/t/post.tsx` — 公開ページ（認証なし）。loader で D1 からトラック名を引き（無ければ `404`）、DO から `stopped` を取得して表示
- action: **まず D1 でトラックの存在（`deleting = 0` を含む — §3）を確認し、無ければ `404`**（loader だけに置くと、削除後も開きっぱなしの投稿ページや action 直叩きで投稿が通ってしまう。D1 照合が第一の門で、`purge` 済み DO の tombstone — §3 — は照合をすり抜けた遅延到着を止める最後の砦、という役割分担）→ `posterId` Cookie（無ければ `crypto.randomUUID()` を発行し httpOnly Cookie で設定、有効期限 1 日）→ `AIZUCHI_TRACK.post(posterId, text)` → `PostResult` をそのまま返す
- UX は元実装 `poster.mjs` を踏襲: 残り文字数カウンタ（`n / 60`）、エラー文言（「60文字を超えています。あと n 文字削ってください」「連投はできません。少し待ってください」「いまは受付を停止しています」）、送信成功で入力クリア
- 入力欄の下に `REACTION_EMOJI` から生成したボタン行を置く。タップで即送信する。コメントと同じ action に intent（`comment` / `react`）で分岐し、`posterId` Cookie の発行は action の冒頭で両経路共通に行う。`ReactResult` も `PostResult` と同様にそのまま返し、`cooldown` / `stopped` の文言はコメントと使い回す（`invalid-emoji` は通常の UI からは起きないので汎用エラーでよい）
- 送信後 `REACTION_COOLDOWN_MS` のあいだボタンを無効化し、サーバー側の拒否と二重に守る。受付停止中は入力欄と一緒にボタン行も無効化する
- **受付再開時の自動復帰**: 観客端末は WS を購読しないため、`{type:"stopped"}` の解除は届かない。停止表示中（loader の `stopped` が真、または直前の `PostResult` / `ReactResult` が `stopped`）のあいだだけ、`useRevalidator` + `setInterval` で **15 秒ごとに loader を再検証**し、`stopped` が偽に戻ったらフォームとボタン行を自動で再有効化する。受付中はポーリングしない（数百台の観客端末が常時ポーリングする状態を作らない）。手動リロードを復帰の前提にしない。**disabled 判定とエラー表示は最新の loader の `stopped` を正とする**: actionData の `stopped` エラーは「送信した時点で停止中だった」記録にすぎず、再検証後もそのまま残り続ける。再検証で loader の `stopped` が偽に戻ったら、過去の actionData に `stopped` エラーが残っていてもフォームとボタン行の disabled を解除し、停止エラーの表示もクリアする（stale な actionData を fresh な loader 状態より優先しない）
- スマホ前提のシンプルな 1 カラム。デザインシステムのトークンに従うが、`AppShell` / アカウントメニューは載せない（観客にサインイン導線を見せない）

### 5. 運営 UI への受付停止トグルとコメント CSV（Stage 02 画面への追記）

- `routes/events/detail.tsx` のトラック行に「受付中 / 停止中」トグルを追加。action から `setStopped` RPC を呼ぶ。表示は `getStopped` を loader で引く
- トラック行に「コメント CSV」リンクを追加。`routes/events/comments-csv.ts`（`/events/:eventId/tracks/:trackId/comments.csv`）が `requireUserWithChapter` → D1 で `trackId` が `eventId` に属することを確認（不存在・不一致は `404`）→ `dump` RPC → `text/csv` を返す
- CSV 整形は純粋関数 `app/features/track/comments-csv.ts`（+テスト）に切る。ヘッダは `id,text,created_at`。`text` はカンマ・改行・`"` を含み得るので RFC 4180 のクォートで包み、`=` `+` `-` `@` 始まりのセルは先頭に `'` を付けて表計算ソフトに数式として評価させない。`created_at` は ISO 8601 で出す
- ファイル名はトラック名を RFC 5987（`filename*=UTF-8''…`）でエンコードし、ASCII フォールバックは `trackId` にする
- この URL は運営画面内のリンクであり、印刷物に載る公開 URL ではないので `urls.ts`（Stage 02 の URL 契約）には加えない

### 制約

- **観客側に WebSocket を張らない**: 投稿はルート action → RPC のみ。理由: 会場の数百台のスマホが WS を張ると接続管理が無意味に重くなる。push が要るのは表示側だけ
- **制限値（60 文字・2 秒・0.5 秒・絵文字セット・直近 20 件）を protocol.ts の定数以外に書かない**: UI のカウンタも DO の判定も同じ定数を import する。理由: 二重定義は必ずズレる
- **DO の SQLite スキーマ変更は `ensure…Schema` 関数の冪等な `CREATE TABLE IF NOT EXISTS` で行う**（ost 方式）。D1 の migrations とは仕組みが別であることを混同しない
- **overlay / stage の画面を先取りしない**: Stage 04 の担当。本ステージの WS は生クライアントで検証する

---

## Files to touch — 変更ファイル

### `apps/aizuchi/`

- `workers/aizuchi-track.ts`, `workers/aizuchi-track-schema.ts`（新規）
- `workers/app.ts`（`/ws` upgrade 振り分けと `X-Token-Generation` の受け渡しを追加）
- `wrangler.toml`（durable_objects, migrations, run_worker_first）
- `migrations/0003_track_lifecycle.sql`（新規。`tracks.view_token_generation` と `events.deleting` / `tracks.deleting`）、`schema.sql`（`migrate:local` で再生成）
- `types/env.d.ts`（`AIZUCHI_TRACK` binding）→ `cf-typegen` 再実行
- `app/features/track/{protocol.ts,protocol.test.ts,post.server.ts,post.server.test.ts,poster-cookie.server.ts,comments-csv.ts,comments-csv.test.ts}`（新規）
- `app/routes/t/post.tsx`（新規）+ 投稿フォーム・リアクションボタンのコンポーネント（`app/features/track/` 配下に併置）
- `app/routes/events/detail.tsx`（受付停止トグル・CSV リンク追記）、`app/routes/events/comments-csv.ts`（新規）、`app/features/registry/registry.server.ts`（トラック削除・イベント削除の `purge` / トークン再発行の世代更新 + `rotateTokenGeneration` の配線）
- `app/routes.ts`（`/t/:trackId`、CSV ルート追加）、`tests/architecture/__snapshots__/route-urls.test.ts.snap`（更新）
- `README.md` / `ARCHITECTURE.md`（DO の責務と WS プロトコルの追記）

---

## Verification — 完了条件と検証

### 完了条件

1. スマホ（または別ブラウザ）から `/t/:trackId` で投稿すると、`/ws?track=…&token=…` を張った生クライアントに `{type:"comment"}` が届く
2. 61 文字・2 秒以内の連投・`stopped` 中の投稿がそれぞれの `reason` で拒否され、投稿ページに文言が出る
3. 受付停止トグルで、接続中のクライアントに `{type:"stopped"}` が届く
4. 不正な `token` での `/ws` が `404` になる
5. トラック削除後、その DO への投稿が `404` になり、接続中の WS が閉じる。purge 済み（tombstone）の DO は直接の `post` / upgrade も受理しない
6. **イベント削除で、全子トラックの行・コメント・投稿者データが消え、各トラックに接続中の WS が閉じる**（複数トラックを持つイベントで確認）。削除中（`deleting = 1`）のイベントには新しいトラックを作れない
7. **`view_token` 再発行後、旧トークンで張られた WS（再発行と前後して到着した照合済み接続を含む）が残らない**
8. 投稿ページの絵文字タップで WS 購読クライアントに `{type:"reaction"}` が届き、0.5 秒以内の連打は拒否される
9. 運営画面の「コメント CSV」で全コメントが古い順にダウンロードでき、未ログインではダウンロードできない
10. **受付停止中に開いていた投稿ページが、再開後は手動リロードなしで（15 秒周期の再検証により）投稿可能に戻る**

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
  - **tombstone**: `purge` 済みの DO への `post` / `react` / upgrade が拒否される（D1 照合を通過済みの遅延到着要求を模す）。`track_state` の初期化契約により、未初期化の DO への `getStopped` / `purge` / 世代比較も安全に動く
  - **`deleting` 遮断**: `deleting = 1` のトラックは投稿 action・`/ws` 照合・CSV が `404` になり、`deleting = 1` のイベントへのトラック作成が拒否される
  - `hello` の `recent` が直近 20 件・古い順であること（DO の挙動なので、型定数しか持たない `protocol.test.ts` ではなくここで検証する）
  - `react` は `REACTION_EMOJI` 外の値を `invalid-emoji` で拒否し、**コメントとリアクションのレート制限が互いに独立である**こと（直前に投稿した人がすぐリアクションできる、の逆も）
  - `dump` が全コメントを古い順で返し、リアクションを含まないこと
  - **トークン世代の直列化**: (a) 旧世代で照合済みの接続が `rotateTokenGeneration` **後**に DO へ到着すると受理されない、(b) rotate **前**に受理済みの旧世代接続が rotate で閉じる、(c) 現行世代の接続は rotate 後も残る、(d) 現在世代より大きい世代の接続は自己修復として世代を進めて受理される
  - **イベント削除**: 複数トラックを持つイベントの削除で全子 DO の `purge` が呼ばれ、D1 の行が残らない。子の purge が途中で失敗した場合に残りの行が消えず、削除の再実行で完了する（`purge` と `deleting` 更新の冪等性を含む）。削除の進行中に同じイベントへの新規トラック作成が拒否される
- **`comments-csv.test.ts`**: カンマ・改行・`"` 入りの `text` が RFC 4180 で正しくクォートされ、`=` 始まりのセルに `'` が付くこと
- **e2e**: 投稿 → WS 受信の疎通（Playwright から生 WebSocket を張る）。未ログインで CSV ルートに到達できないこと。受付停止 → 再開後、開いたままの投稿ページが再検証で復帰して投稿できること（インターバルはテスト用に短縮可能にしておく）

### 手動 E2E

1. `pnpm --filter @gdgjp/aizuchi dev` → 運営でイベント・トラック作成（Stage 02 の手順）
2. `npx wscat -c "ws://localhost:5194/ws?track=<id>&token=<token>"` → `hello` が届く
3. 別ブラウザで `http://localhost:5194/t/<id>` → 「テスト」と投稿 → wscat に `comment` が届く
4. 連投して「連投はできません」、61 文字で「60文字を超えています」が出る
5. 運営画面で停止 → wscat に `stopped: true`、投稿ページに「受付を停止しています」
6. **投稿ページのタブを開いたまま**運営画面で再開 → リロードせずに 15 秒以内でフォームが再有効化され、同じタブから投稿が通る
7. 運営画面で `view_token` を再発行 → 旧トークンの wscat が切断され、再接続も `404` になる。新トークンの wscat は繋がる
8. トラックを 2 本持つイベントを削除 → 両方の wscat が切断され、`/t/<id>` への投稿が両方 `404` になる
9. 絵文字をタップ → wscat に `reaction` が届く。連打すると 0.5 秒空くまでボタンが無効になる
10. 運営画面の「コメント CSV」→ 投稿したコメントが古い順で入った CSV がダウンロードされる
