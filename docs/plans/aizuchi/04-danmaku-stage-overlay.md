# Stage 04 — danmaku-stage-overlay 弾幕描画の移植と overlay / stage ページ

## Context — 背景とリポジトリ状況

### なぜやるか

全体方針は [`00-overview.md`](00-overview.md)。**着手前に必ず読むこと。**

表示側を完成させる。元実装の核である弾幕描画（レーン配置・流速・同時 30 本上限）を移植し、透過背景の overlay ページと登壇者向け stage ページを作る。これで「観客が投稿 → スライドの上を弾幕が流れる」が Web だけで一周する。デスクトップシェル（Stage 05）はこの overlay ページを透過ウィンドウに表示するだけの存在になる。

元実装の「貼り方 3 通り」のうち、移植するのは:

- **方式 A**: overlay ページを単体で全画面表示（overlay ページそのもの）
- **方式 B**: 画面キャプチャをブラウザ内で合成（stage ページの機能）
- **方式 C**: 透過ウィンドウ（Stage 05 のシェルが方式 A の overlay を重ねる）

Chrome 拡張（旧・貼り方の一つ）は廃止済みで移植しない（`00-overview.md` §1）。

### 依存と対象範囲

- **先行ステージ**: Stage 03（`/ws` と `TrackMessage` プロトコル、`view_token` 照合）
- **対象**: `apps/aizuchi/` のみ
- **本ステージで作らないもの**: デスクトップシェルと `/download/:os`（Stage 05）。stage ページの「アプリを入手」ボタンは置くが、リンク先ルートは Stage 05 で実装する

### 読むべきもの

- [`00-overview.md`](00-overview.md) §2・§4
- **元実装 `danmaku-slide/public/lib/danmaku.mjs` と `renderer.mjs`** — 弾幕エンジン本体（レーン割り当て・衝突回避・`maxActive = 30`・単一 Canvas への描画）。**ロジックはこれが正本。挙動を変えずに TS へ移植する**
- 元実装 `danmaku-slide/test/` の danmaku 系テスト — 移植対象のテストケース
- 元実装 `danmaku-slide/public/lib/{overlay.mjs,overlay-bar.mjs,stage.mjs,capture.mjs,screens.mjs}` — overlay の起動・操作バー、stage のフィード表示（上限 80 件）と方式 B の画面合成
- `apps/aizuchi/app/features/track/protocol.ts`（Stage 03）— WS メッセージ型
- `apps/screen/app/routes/out.$stageId.$slot.$kind.tsx` — 認証なし・アプリシェルなしの出力専用ページの作り

### 再利用する既存実装（書き直さない）

- **弾幕エンジン**: `danmaku.mjs` / `renderer.mjs` を `app/features/danmaku/` へ TS 化して移植。アルゴリズムの書き直し・「改善」はしない。既存テストも一緒に移植して挙動を固定する
- `app/features/registry/urls.ts`（Stage 02）— URL 契約

---

## Design — 設計

### 1. 弾幕エンジンの移植（`app/features/danmaku/`）

- `engine.ts` + `engine.test.ts` — `danmaku.mjs` の純粋ロジック（レーン管理・タイミング）。DOM / Canvas 非依存の部分を分離して vitest でテスト
- `renderer.ts` — `renderer.mjs` の移植。**描画は単一の `<canvas>` に対する `strokeText` / `fillText` であり、コメントごとの DOM 要素は作らない**（元実装どおり。本文を DOM に入れないことがそのまま XSS 対策になる）。方式 B の画面キャプチャ合成も同じ Canvas への `drawImage`（`draw()` の `backdrop` 引数）で行う。React には載せず素の TS のまま移植し、React 側は `<canvas>` マウント用の薄い wrapper コンポーネント 1 つ
- 定数 `MAX_ACTIVE = 30` はエンジン側に置き、元実装と同値にする
- `{type:"reaction"}`（Stage 03 で追加）は、絵文字 1 文字をコメントより大きいフォントサイズ（固定 1 種）で流す。Canvas 描画なので CSS では拡大できない。**renderer に「コメント用 / リアクション用」の 2 種の `ctx.font` を持たせ、計測（`measure`）と描画（`draw`）で同じ種別のフォントを選ぶ**。元実装の `widthCache` はフォント 1 種前提（`#applyContext` でクリア）なので、**キャッシュのキーをフォント種別 + 文面に拡張する**（またはフォント種別ごとに Map を分ける）— 計測と描画のフォントがズレると幅が狂い、レーン割り当て（衝突回避）が壊れるため。エンジンには renderer が測った描画幅をそのまま渡し、幅 → レーン・流速の計算式は変えない。エンジン API にフォントの概念は足さない
- **ライセンス表示の保持**: 移植元 `danmaku-slide` は MIT ライセンス（ルート `LICENSE`、`Copyright (c) 2026 tenhou`）であり、著作権表示と許諾文を移植コードのすべての複製に残す義務がある。元の `LICENSE` 全文を **`apps/aizuchi/LICENSE.danmaku-slide`** としてコピーし（冒頭に「`app/features/danmaku/` ほか danmaku-slide 由来のコードに適用される」旨の出自 1 行を付す）、`README.md` の「元実装」節から参照する。配布バイナリへの同梱は Stage 05 の担当
- レーンと `MAX_ACTIVE = 30` の枠はコメントと共有するが、**枠はコメント優先**とする: 枠が埋まっているあいだに届いたリアクションは待たせず捨てる（コメントは元実装どおり枠が空いてから流れる）。リアクションは 1 人 0.5 秒間隔で送れてコメントの 4 倍の流量になり得るため、待ち行列に積むとスライド本文が絵文字で埋もれる。この間引きはメッセージをエンジンへ渡す手前（`DanmakuSurface` 側）で行い、エンジン本体は変えない

### 2. overlay ページ（`/overlay/:trackId/:token`）

- `routes/overlay/view.tsx` — 認証なし。loader で D1 の `view_token` を照合（不一致 `404`）し、クライアントで `/ws` に接続
- **背景は完全透過**（`background: transparent`）。`AppShell` もデザインシステムのページ骨格も載せない。方式 A（単体全画面）では黒背景が欲しいので、クエリ `?bg=black` で切り替える（元実装の overlay.html の意味論を踏襲）
- 元実装 `overlay-bar.mjs` 相当の操作バー（マウスホバー時のみ表示: 一時停止・クリア）を移植
- **自動再接続**: WS 切断時は指数バックオフ（1s→2s→…上限 30s）で再接続。再接続時は `hello` の `recent` を**無視**して以後の `comment` だけ流す（復帰時に過去分が一斉に流れるのを防ぐ。`00-overview.md` §7）
- `prefers-reduced-motion` やテーマ切替は対象外（投影用の特殊ページであり、閲覧者 UI ではない）

### 3. stage ページ（`/stage/:trackId/:token`）

登壇者の手元画面。認証なし（token が鍵）。元実装 `stage.html` / `stage.mjs` の構成を踏襲:

- コメントの時系列フィード（新着が上、最大 80 件で古いものを落とす — 元実装と同値）。リアクションはフィードに積まない（流れ物であり、履歴としての価値は薄い）
- 貼り方の案内と導線:
  - 方式 C（既定）: 「アプリを入手」ボタン（macOS / Windows。リンク先 `/download/:os` は Stage 05 実装。本ステージでは disabled + 「準備中」でよい）と、シェルに渡す overlay URL のコピー
  - 方式 A: overlay ページを新しいウィンドウで開くボタン（`?bg=black`）
  - 方式 B: 画面キャプチャ合成の開始ボタン（`capture.mjs` 移植。`getDisplayMedia` でスライドのウィンドウを選び、その上に弾幕を合成表示）
  - 配信（OBS）: 方式 A の応用として、overlay URL を OBS の**ブラウザソース**に入れる手順を案内する（`00-overview.md` §9.2。背景透過のままレイヤー合成でき、デスクトップごとキャプチャする方式より合成が素直）。overlay URL のコピーと短い手順文のみで、専用ルートは作らない
- このページはデザインシステムの部品を使ってよい（観客ではなく登壇者向けの操作画面のため）。ただし `GdgAccountMenu` は載せない（認証なしのため）

### 4. WS クライアント（`app/features/track/use-live-track.ts`）

`apps/ost/app/features/board/use-live-board.ts` を手本に、`/ws` へ接続して `TrackMessage` を流す React hook を 1 つ作り、overlay と stage で共用する。再接続ポリシー（§2）はこの hook に持たせる。

### 制約

- **弾幕エンジンの挙動を変えない**: 流速・レーン数・30 本上限は元実装と同値。理由: ハッカソンで実地検証済みの調整値であり、「スライド本文が弾幕で埋もれない」制約を担っている。変えたくなったら移植完了後に別 PR で
- **overlay ページに認証・アカウント UI・計測を足さない**: 透過ウィンドウとして最前面に常駐するページであり、描画以外の一切を載せない
- **`check-design-harness.mjs` / `check-ui-conventions.mjs` の扱い**: overlay は素の Canvas 描画のため対象外にする必要があれば、除外ではなく「対象リストに加えない」方向で収める（既存スクリプトの除外機構を確認し、無理に通すための空仕様を作らない）
- **Stage 05 の担当を先取りしない**: `/download/:os` ルートとシェル本体は作らない

---

## Files to touch — 変更ファイル

### `apps/aizuchi/`

- `app/features/danmaku/{engine.ts,engine.test.ts,renderer.ts,DanmakuSurface.tsx}`（新規・元実装からの移植）
- `app/features/track/{use-live-track.ts,use-live-track.test.ts}`（新規）
- `app/routes/overlay/view.tsx`, `app/routes/stage/view.tsx`（新規）+ stage 用コンポーネント（フィード・貼り方案内。`app/features/stage/` 配下、新規）
- 方式 B: `app/features/stage/capture.ts`（`capture.mjs` 移植、新規）
- `app/routes.ts`（`/overlay/:trackId/:token`, `/stage/:trackId/:token` 追加）、`tests/architecture/__snapshots__/route-urls.test.ts.snap`（更新）
- `app/routes/events/detail.tsx`（トラック行に stage / overlay URL 導線が無ければ追記）
- `LICENSE.danmaku-slide`（新規。移植元 MIT ライセンス全文のコピー — Design §1）
- `README.md` / `ARCHITECTURE.md`（表示側の構成と OBS ブラウザソース手順、ライセンス参照の追記）

---

## Verification — 完了条件と検証

### 完了条件

1. 投稿ページから送ったコメントが、overlay ページ上を右から左へ流れる
2. 同時 31 本目が表示されず、枠が空いてから流れる（上限 30 本）
3. overlay の背景が透過（`?bg=black` で黒）。stage のフィードに新着が上で積まれ、80 件で頭打ち
4. dev サーバーを再起動しても overlay が自動再接続し、再接続時に過去コメントが一斉再生されない
5. 方式 B: stage から画面キャプチャを選ぶと、キャプチャ映像の上に弾幕が合成される
6. 投稿ページの絵文字タップで、overlay に絵文字がコメントより大きく流れる
7. OBS のブラウザソースに overlay URL を入れると、背景透過で弾幕だけが合成される（手動確認。stage ページに手順が載っている）

### コマンド

```sh
pnpm --filter @gdgjp/aizuchi typecheck
pnpm --filter @gdgjp/aizuchi test
pnpm --filter @gdgjp/aizuchi build
pnpm --filter @gdgjp/aizuchi test:e2e
node scripts/check-ui-conventions.mjs --app apps/aizuchi
pnpm ci:quick
```

### 回帰として固定すべきテスト

- **`engine.test.ts`（元実装のテストを移植）**: レーン割り当て・30 本上限・テキスト幅による流速。**移植で挙動が変わっていないことの証明**がこのテストの役割。幅の大きい弾幕（リアクション相当）が混ざってもレーン割り当てが崩れないケースを 1 つ足す
- **`DanmakuSurface` のテスト**: 枠が埋まっているあいだのリアクションが捨てられ、コメントは枠が空いてから流れること（コメント優先の間引き）
- **`use-live-track.test.ts`**: 切断 → バックオフ再接続、再接続後の `hello.recent` を無視する（無視しないと、Wi-Fi 瞬断のたびに直近 20 件が二重に流れる）
- **renderer の幅計測**: コメント用とリアクション用で `measure` が別々のフォントで測り、幅キャッシュがフォント種別をまたいで混ざらないこと（モックの `ctx` で検証。混ざるとレーン割り当てが壊れる）
- **e2e**: Canvas 描画のためコメントごとの DOM 要素は存在しない。overlay では wrapper（`DanmakuSurface`）が流れている本数を `data-active-count` 属性に反映するようにし、投稿 → 属性が増えることを検証する（Playwright）。stage のフィードは DOM なので新着表示をそのまま検証する。不正 token の overlay / stage が `404`

### 手動 E2E

1. 運営でトラック作成 → stage URL を開く
2. スマホで投稿 → stage のフィードと、別窓の overlay（方式 A）に弾幕が出る
3. overlay を開いたまま dev サーバー再起動 → 数秒で再接続し、新規投稿がまた流れる
4. 連投スクリプト等で 30 本超を流し、上限で詰まらず順次表示されることを目視
5. 方式 B: stage からウィンドウを選択 → 合成表示を確認
6. スマホで絵文字をタップ → overlay にコメントより大きい絵文字が流れ、stage のフィードには積まれない
7. OBS のブラウザソースに overlay URL を入れ、背景透過で弾幕だけが乗ることを確認（stage ページの手順どおり）
