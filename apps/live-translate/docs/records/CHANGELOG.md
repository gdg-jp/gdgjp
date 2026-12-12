# 変更履歴・設計決定記録 (CHANGELOG / ADR)

## [0.2.0] - 2026-12-12

### Added
- **P1 画面分離 (`/display`)**: `BroadcastChannelTransport`（`SubtitleTransport` 実装）により、コントローラー画面から別ウィンドウ／タブの `/display` へ字幕・表示設定・翻訳先言語・稼働状態をリアルタイム同期。`/display` にはホバー／フォーカス時のみ表示されるフルスクリーン切替・文字サイズ調整オーバーレイを実装。
- **P1 事前コンテキスト・専門用語設定 (`ContextDrawer`)**: 登壇タイトル・技術的背景・専門用語メモを `localStorage` に保持し、4,000 文字上限バリデーション・用語バイアス抽出 (`customVocabulary`)・稼働中変更時の「変更を適用して再接続」フローを実装。
- **78 言語対応・独立 2 ペイン表示**: Gemini Live Translate 公式 78 言語の検索可能ピッカー（`LanguageCombobox`）と、連続発話の自動分割・原文／訳文独立自動スクロール 2 ペインを実装。

## [0.1.0] - 2026-12-12

### Added
- `apps/live-translate` 初期ドキュメント構造（`AGENTS.md`, `CLAUDE.md`, `ARCHITECTURE.md`, `README.md`, `docs/*`）をセットアップ。
- `docs/applications.md` に `apps/live-translate/` を登録。

### Architecture Decision Records (ADR)

#### ADR-001: `gdg-jp/gdgjp` モノレポへの統合 (`apps/live-translate/`)
- **決定**: 独立リポジトリではなく `gdg-jp/gdgjp` の `apps/live-translate/` として構築する。
- **理由**: `@gdgjp/gdg-lib`（OIDC 認証・ライブクレーム・React フック）、`@gdgjp/design-system`（統一 UI・アクセシビリティ・ダークテーマ）、および既存の Cloudflare Workers / Turborepo / Biome / CI ガードレールをそのまま活用でき、イベント運営ツール群（`mc`, `screen`, `ost` 等）と一貫した運用が可能になるため。

#### ADR-002: `accounts.gdgs.jp` OIDC + Cloudflare Worker による Ephemeral Token 発行
- **決定**: `@gdgjp/gdg-lib` の標準 RP 構成（`user` + `oidc_session` の最小 D1 + `ACCOUNTS` Service Binding）でログイン・`organizer` ロール認可を行い、`POST /api/auth/ephemeral-token` がサーバー側で `bidiGenerateContentSetup` ロック付きの短命トークンを発行する。クライアントは音声を直接 Gemini Live API (`v1beta`) へ送信する。
- **理由**: `GEMINI_API_KEY` をブラウザに露出させず、許可された運営者のみに利用を制限しつつ、Worker の音声中継による遅延や WebSocket 接続コスト増を回避するため。開発時および将来の拡張向けに `SessionAuthProvider` インターフェースで抽象化を維持する。

#### ADR-003: `gemini-4-live-translate` の採用と環境変数によるモデル切り離し
- **決定**: 本番モデルに `gemini-4-live-translate` を採用し、環境変数 `GEMINI_LIVE_TRANSLATE_MODEL` で設定可能にする。あわせて `contextWindowCompression` と `sessionResumption` を標準有効化する。
- **理由**: 汎用対話モデル（`gemini-4-live`）はターン制・VAD 割り込みにより長尺登壇スピーチで翻訳出力が途切れるリスクがあり、さらに `responseModalities: ["AUDIO"]` 必須のためテキストのみの大幅コスト削減もできない。連続通訳専用の `gemini-4-live-translate` がイベント用途に最も適しており、環境変数化により将来のモデル更新にも即応できる。

#### ADR-004: モノレポデザインハーネス準拠とイベント向け表示工夫
- **決定**: `@gdgjp/design-system` と `--gdg-*` トークンのみで UI を構築し（デフォルトダークテーマ）、字幕レイアウトに「上下ペア」「2カラム」に加えて「コンパクト（直近3行表示）」を取り入れる。
- **理由**: `TOKEN-NO-RAW-COLOR` 等の自動チェックに適合させつつ、プロジェクター投影とオンライン配信オーバーレイの双方で高い視認性を確保するため。
