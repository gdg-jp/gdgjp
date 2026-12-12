# Stage 05 — desktop-shell-release 透過シェルの移植とバイナリ配布

## Context — 背景とリポジトリ状況

### なぜやるか

全体方針は [`00-overview.md`](00-overview.md)。**着手前に必ず読むこと。**

貼り方 C（既定）の Electron 透過シェルをモノレポへ移植し、バイナリを GitHub Releases で配布できるようにする。シェルはソース約 24KB の薄いガワで、透過・最前面・クリック透過のウィンドウに overlay ページ（Stage 04）を表示するだけである。機能は全部 Web 側にあるため、**バイナリの更新はほぼ発生しない**——この性質が「コード署名を当面先送りにする」決定（`00-overview.md` §1）の前提になっている。

### 依存と対象範囲

- **先行ステージ**: Stage 04（overlay ページと URL 形式）。ただしシェル本体の移植・リリース CI の整備は Stage 04 完了前に着手できる（実機検証だけが overlay 完成待ち）
- **対象**: `apps/aizuchi/desktop/`（新規・**pnpm workspace 外**）、`.github/workflows/`（リリースワークフロー新規）、`apps/aizuchi/`（`/download/:os` ルート）
- **本ステージで作らないもの**: コード署名・公証（将来の拡張）、自動アップデート機構（薄いガワには不要）

### 読むべきもの

- [`00-overview.md`](00-overview.md) §1（配布・署名の決定）・§7（無署名 UX のリスク）
- **元実装 `danmaku-slide/desktop/`**（`main.cjs`, `preload.cjs`, `setup.html`, `package.json`, `README.md`）— シェル本体。`main.cjs:11-12` の `ORIGIN`（`DANMAKU_ORIGIN` で差し替え可、既定は Firebase 本番）が接続先
- **元実装 `danmaku-slide/scripts/pack-app.mjs`** — mac / Windows のクロスビルド（macOS ランナー 1 台で両方作れる）。移植してほぼそのまま使う
- `.github/workflows/deploy.yml` と `.github/scripts/workflows.test.mjs` — 既存ワークフローの書き方・検査対象

### 再利用する既存実装（書き直さない）

- **`danmaku-slide/desktop/` 一式**: 透過・最前面・クリック透過・全画面スライドショー上に残るための実装はハッカソンで実機検証済み。ウィンドウ制御のロジックは変えない
- **`danmaku-slide/scripts/pack-app.mjs`**: クロスビルド済みのパッケージングスクリプト

---

## Design — 設計

### 1. `apps/aizuchi/desktop/` への移植

- `desktop/` を**自己完結した npm パッケージに作り直す**。元実装の `desktop/package.json` は name/version/main しか持たず、`electron` / `@electron/packager` は**リポジトリルートの devDependencies**にある（`danmaku-slide/package.json` の `"shell": "electron desktop/main.cjs"` 参照）。モノレポではルートに寄生できないため:
  - `desktop/package.json` に `electron` と `@electron/packager` を devDependencies として追加し、`start`（`electron main.cjs`）と `pack`（`node scripts/pack-app.mjs`）の scripts を定義する
  - `desktop/package-lock.json` を生成してコミットする（**無いと CI の `npm ci` が失敗する**）
  - アイコン資産は元実装の `assets/icon/`（desktop/ の外）にあるので `desktop/assets/` へコピーし、`pack-app.mjs` のパス（元は cwd=リポジトリルート前提で `dir: 'desktop'`、`icon: 'assets/icon/…'`）を **cwd=desktop/ 前提に書き換える**
  - **配布対象アーキテクチャの変更**: 元実装の `--all` は `platform: ['darwin','win32'] × arch: ['arm64','x64']` で、macOS だけで arm64 / x64 の 2 つの zip ができる。固定 URL へ 302 する `/download/mac`（§3）では利用者の CPU に合う方を選べないため、移植版の `--all` は **macOS は `arch: 'universal'`（@electron/packager が `@electron/universal` で arm64 + x64 を 1 つの .app に束ねる）、Windows は `x64` の計 2 資産**に変更する。このとき `platform: ['darwin','win32']` と `arch: ['universal','x64']` を**一度の `packager()` 呼び出しに同時に渡してはならない** — 配列は直積で展開されるため、`win32/universal` や `darwin/x64` といった意図しない組み合わせまで生成される。`--all` は **`packager({ platform: 'darwin', arch: 'universal' })` と `packager({ platform: 'win32', arch: 'x64' })` の 2 回の呼び出しに分けて**順に実行し、出力を狙った 2 資産だけにする。Universal を選ぶ理由: (1) シェルは native module を持たない（元実装の設計コメントどおり）ので packager の universal 合成がそのまま使える、(2) ブラウザからは Mac の CPU を確実に判定できず（`navigator.platform` は arm でも `MacIntel`）、ダウンロード画面で CPU を選ばせるのは「自分の Mac の CPU を知らない利用者」に判断を押し付ける、(3) 固定 1 リンクの `/download/mac` 設計（§3）と「アプリを入手」ボタン 1 個の UX を保てる。代償は zip サイズ約 2 倍だが、更新がほぼ発生しない 1 回きりのダウンロードなので許容する。`--all` なしは従来どおり現在の OS / CPU のみ（ローカル検証用）
  - **移植元ライセンスの同梱**: `danmaku-slide` ルートの MIT `LICENSE` を `desktop/LICENSE` としてコピーする（`desktop/` 一式がこのライセンスの適用対象のため。Web 側移植コードの `apps/aizuchi/LICENSE.danmaku-slide` は Stage 04 で配置済み）。`pack-app.mjs` の zip 工程で、**macOS は `.app` と並べて、Windows はアプリフォルダ直下に `LICENSE` を入れて**から固め、配布物のすべての複製に著作権表示が残るようにする（asar 内にも `dir` 直下のファイルとして入るが、利用者が開けない場所だけに置かない）
- **pnpm workspace の glob は `apps/*`（1 階層）なので `apps/aizuchi/desktop/` は workspace に入らず、Electron（約 250MB）は通常の `pnpm install` に乗らない。** この性質を壊さないこと（`pnpm-workspace.yaml` に glob を足さない）
- `main.cjs` の変更点:
  - 既定 `ORIGIN` を `https://aizuchi.gdgs.jp` に差し替え（環境変数での上書きは `AIZUCHI_ORIGIN` に改名）
  - overlay の URL 形式を Stage 04 の `/overlay/:trackId/:token` に合わせる。セットアップ画面（`setup.html`）は、stage ページでコピーした **overlay URL をそのまま貼り付ける**方式にする（元実装のトラック指定 UI から変更。token が URL に含まれるため、URL 丸ごと渡すのが最も間違いがない）。貼られた URL は `ORIGIN` と同一オリジンのときだけ読み込む（任意 URL を透過最前面ウィンドウで開かせない）
- `desktop/README.md`: ローカルでの起動（`npm install && npm start`）、`AIZUCHI_ORIGIN` でのローカル dev 接続、ビルド手順を記載

### 2. リリース CI（`.github/workflows/release-aizuchi-shell.yml`）

- トリガー: タグ `aizuchi-shell/v*` の push のみ。**他のタグ・ブランチでは動かない**（モノレポの他アプリのリリース運用と衝突させない）
- ジョブ: `runs-on: macos-latest` 1 本。`apps/aizuchi/desktop/` で `npm ci` → **`npm run pack -- --all`** で mac と Windows を両方ビルドする（**`--all` を落とさない**: 元実装の pack-app.mjs は `--all` なしだと `process.platform` / `process.arch` だけを対象にするため、macOS ランナーで `npm run pack` を実行しても Windows の zip が生成されない）。それぞれ **zip に固める（元実装どおり。dmg は作らない**— pack-app.mjs に dmg 生成は存在しない）→ **Release へ添付する前に、期待する全資産（`dist/<name>-darwin-universal.zip` と `dist/<name>-win32-x64.zip` — §1 の配布対象）が存在することを `test -f` 等で検査し、欠けていたらジョブを失敗させる。あわせて `dist/` の zip がこの 2 つだけであることも検査し、直積展開（§1）の復活を検知する** → `softprops/action-gh-release`（または `gh release create`）でそのタグの Release に添付。`permissions: contents: write`
- Release の本文テンプレートに**無署名バイナリの初回起動手順**を含める。macOS は **`xattr -cr <app>`（ターミナル 1 行）を正とする** — 元実装の pack-app.mjs 自身が「Sequoia 以降、右クリック→開く は効かない」と明記している。右クリック→開くは旧 macOS 向けの補助として添える。Windows は SmartScreen の「詳細情報→実行」
- モノレポ CI（`run-ci.mjs` / `changed-workspaces.mjs`）には **desktop/ を登録しない**。`biome.json` が desktop/ を対象にする場合は ignore に加える（vanilla CJS のため）

### 3. ダウンロード導線（`/download/:os`）

- `routes/download/redirect.ts` — `os` は `mac` | `win`。D1 もハードコード一覧も使わず、`app/features/download/release.ts` の定数 `SHELL_VERSION`（例 `"1.0.0"`）から GitHub Releases の資産 URL（`https://github.com/gdg-jp/gdgjp/releases/download/aizuchi-shell/v<ver>/<asset>`）を組み立てて `302`
  - 元実装の `/app.html` → Releases `latest` 方式は、モノレポでは latest が他アプリのタグを指し得るため使えない。バージョン定数方式ならシェル更新時に定数を 1 行上げるだけで済む（更新はほぼ発生しない）
  - 資産名は §1 の配布対象と一致させる: `mac` → `<name>-darwin-universal.zip`（Universal なので Apple Silicon / Intel のどちらでも動き、CPU 判定は不要）、`win` → `<name>-win32-x64.zip`。**`release.ts` の資産名は pack-app.mjs が実際に出力する zip 名から転記し、`release.test.ts` と §2 の存在検査の両方で同じ名前を固定する**（リンクと実資産のズレは 404 として観客ではなく登壇者に当日出る事故になるため）
- Stage 04 で disabled にしていた stage ページの「アプリを入手」ボタンを有効化し、`/download/mac` / `/download/win` へ繋ぐ。ボタンの脇に初回起動の回避手順（macOS は `xattr -cr`、§2 と同内容）への注記を置く

### 制約

- **`apps/aizuchi/desktop/` を pnpm workspace に入れない**: 理由は §1 のとおり（全開発者の install に Electron を乗せない）。CI のリリースジョブだけが desktop/ 内で `npm ci` する
- **バイナリ・ビルド生成物を git に入れない**: `.gitignore` に `apps/aizuchi/desktop/dist/` 等を追加。配布は Releases のみ
- **シェルに機能を足さない**: 弾幕の見た目・操作は全部 Web 側（overlay ページ）で実装する。シェルを太らせるとバイナリ更新＝無署名配布の痛みが再発する
- **`setup.html` のオリジン検査を緩めない**: 同一オリジン以外のロードを拒否する検査は、透過・最前面・クリック透過ウィンドウで任意サイトを開かせないための安全装置である

---

## Files to touch — 変更ファイル

### `apps/aizuchi/desktop/`（すべて新規・元実装からの移植）

- `package.json`（devDependencies と scripts を新設 — §1）, `package-lock.json`（生成してコミット）, `main.cjs`, `preload.cjs`, `setup.html`, `README.md`
- `LICENSE`（移植元 MIT ライセンスのコピー — §1）
- `scripts/pack-app.mjs`（`danmaku-slide/scripts/pack-app.mjs` の移植。cwd=desktop/ 前提にパスを書き換え、`--all` を darwin/universal と win32/x64 の **2 回の `packager()` 呼び出し**に分けて直積展開を避け — §1、zip に LICENSE を同梱して自己完結させる）
- `assets/`（アイコン資産。元実装の `assets/icon/` からコピー）

### `.github/`

- `.github/workflows/release-aizuchi-shell.yml`（新規）
- `.github/scripts/workflows.test.mjs`（新ワークフローが検査対象に入る場合のみ追記）

### `apps/aizuchi/`

- `app/features/download/{release.ts,release.test.ts}`（新規）
- `app/routes/download/redirect.ts`（新規）、`app/routes.ts`、`tests/architecture/__snapshots__/route-urls.test.ts.snap`（更新)
- stage ページの「アプリを入手」有効化（Stage 04 のコンポーネント）
- `README.md`（配布とリリース手順の追記）

### ルート

- `.gitignore`（desktop のビルド生成物）、`biome.json`（desktop/ を ignore する場合）

---

## Verification — 完了条件と検証

### 完了条件

1. タグ `aizuchi-shell/v1.0.0` を push すると、GitHub Release に macOS（Universal）と Windows（x64）の zip が添付される。片方でも欠けるとワークフローが添付前に失敗する。`win32-universal` 等の直積の組み合わせは生成されない
2. `/download/mac` と `/download/win` が実在する資産名へ `302` する（`release.ts` の名前が pack 出力と一致している）
3. macOS 実機（Apple Silicon と Intel のどちらでも同じ zip）で、ダウンロードしたシェルが `xattr -cr` 後に起動し、stage ページでコピーした overlay URL を貼ると、全画面スライドショーの上に弾幕が流れ、クリックがスライドに通る
4. 通常の `pnpm install`（リポジトリルート）で Electron がダウンロードされない
5. 配布 zip を展開すると移植元の MIT `LICENSE` が同梱されている

### コマンド

```sh
# ローカルでのシェル動作確認（workspace 外なので npm）
cd apps/aizuchi/desktop && npm install
AIZUCHI_ORIGIN=http://localhost:5194 npm start
# パッケージング（macOS 上で mac/win 両方。cwd は desktop/。--all を忘れると現在の OS/CPU のみ）
npm run pack -- --all
ls dist/*.zip   # darwin-universal と win32-x64 の 2 つだけがあること（win32-universal 等の直積が無いこと）
# モノレポ側
pnpm --filter @gdgjp/aizuchi test
node --test .github/scripts/*.test.mjs
pnpm ci:quick
```

### 回帰として固定すべきテスト

- **`release.test.ts`**: `SHELL_VERSION` から組む資産 URL の形式固定（タグ接頭辞 `aizuchi-shell/v` を含む。**接頭辞が落ちると他アプリの Release を指す**）。資産名が `darwin-universal` / `win32-x64` の zip 名（§3）であることも固定する
- **ワークフローのタグフィルタ**: `aizuchi-shell/v*` 以外で走らないこと（`workflows.test.mjs` で検査できる形にする）
- **`pnpm install` の軽さ**: ルート install の依存に electron が現れないこと（lockfile に `apps/aizuchi/desktop` が載っていないことの確認を手動 E2E に含める）

### 手動 E2E

1. `git tag aizuchi-shell/v1.0.0 && git push origin aizuchi-shell/v1.0.0` → Actions 完走 → Release に mac / win の資産
2. mac 実機でダウンロード → Gatekeeper 警告（「壊れているため開けません」）→ `xattr -cr <app>` → セットアップ画面
3. stage ページから overlay URL をコピーして貼り付け → 透過ウィンドウに弾幕
4. Keynote / PowerPoint の全画面スライドショー上に重ね、スマホから投稿 → 弾幕がスライドの上を流れ、クリックがスライドに通る
5. 異なるオリジンの URL を貼ると拒否される
