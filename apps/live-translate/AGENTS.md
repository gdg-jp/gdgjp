# live-translate (`translate.gdgs.jp`)

`apps/live-translate/` は、GDG Japan の勉強会・イベント・オンライン配信向けに、`gemini-4-live-translate` を用いた低遅延のリアルタイム文字起こし・翻訳字幕を提供するアプリケーションです。

## Project Guidelines

- モノレポ全体の規約（`../../AGENTS.md`・`../AGENTS.md`）を遵守しつつ、本アプリ固有の設計・仕様・運用ルールの真実の源泉（Single Source of Truth）は本ディレクトリ配下の `docs/`（[docs/README.md](docs/README.md)）とします。
- ドキュメント・UI文言は日本語で記述します（技術用語・識別子・コード例を除く）。
- 段階的開発ルール：まず P0（MVP）の実装・テスト・実機確認を完了し、承認後に P1（`/display` 分離・事前コンテキスト `systemInstruction` UI）へ着手します。
- 設計変更・スキーマ変更・重要判断を行った場合は、必ず [docs/records/CHANGELOG.md](docs/records/CHANGELOG.md) に変更履歴または ADR を追記します。
- **User-First Rule**: ユーザーが直接コードを編集して `docs/` と乖離した場合は、明白な問題がある場合を除きユーザーの編集を優先し、`docs/` 側を更新して整合させます。
- **Git 自動コミット運用**: 意味のある作業区切りごとに、検証（lint / typecheck / test）を通過したうえで Conventional Commits（例: `feat(live-translate): ...`, `docs(live-translate): ...`）でコミットします。
- **本番デプロイの自動実行禁止**: ユーザーから明示的な指示がない限り、本番環境へのデプロイ（`wrangler deploy` 等）を自動実行してはいけません。
- **モノレポ固有制約**:
  - コードコメント原則禁止（`scripts/check-code-comments.mjs`）
  - 生 `useEffect` / 生タイマー禁止（`@gdgjp/gdg-lib/react` および `@gdgjp/gdg-lib/timing` を使用、`scripts/check-effects.mjs`）
  - デザインハーネス準拠（`@gdgjp/design-system` のコンポーネント・`--gdg-*` トークンのみ使用し、TSX への色直書きや `NativeSelect` を禁止）
  - Feature-first 構成（`app/features/<domain>/`、`app/` 内での `cloudflare:workers` 直接 import 禁止）

## 主要コマンド（リポジトリルートまたはアプリ内から実行）

```sh
pnpm --filter @gdgjp/live-translate migrate:local
pnpm --filter @gdgjp/live-translate dev           # http://localhost:5194
pnpm --filter @gdgjp/live-translate typecheck
pnpm --filter @gdgjp/live-translate test
pnpm --filter @gdgjp/live-translate build
pnpm --filter @gdgjp/live-translate test:e2e
pnpm lint
```

構造とモジュール責務の詳細は [ARCHITECTURE.md](ARCHITECTURE.md) を参照してください。
