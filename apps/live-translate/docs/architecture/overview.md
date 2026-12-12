# システム概要・技術スタック

## 1. 目的と位置づけ

GDG Japan のイベント・勉強会・登壇・オンライン配信において、話者の音声（マイク入力またはブラウザ他タブ音声）をリアルタイムに文字起こし・翻訳し、会場プロジェクターや画面上で視認しやすい字幕として表示する Web アプリケーションです。

### 段階的開発スコープ

- **P0（MVP / 実装・検証済み）**
  - 複数マイクからの入力デバイス直接選択（`devicechange` 追従、入力レベルメーター表示、未許可空 `deviceId` 防御）
  - ブラウザ他タブ音声キャプチャ（`getDisplayMedia` から音声のみ抽出、映像トラック即時破棄）
  - `gemini-4-live-translate`（環境変数 `GEMINI_LIVE_TRANSLATE_MODEL` で変更可）を用いた低遅延リアルタイム字幕翻訳（78 言語対応・検索可能な言語ピッカー）
  - 原文・翻訳文の独立 2 ペイン同時表示（文末・文字数での連続発話自動分割）、翻訳先のみ／原文のみ表示切替、`echoTargetLanguage: false` 時の原文フォールバック
  - 会場視認性調整（文字サイズ 16px〜72px、ダークテーマ標準／ライト切替、3種の表示レイアウト：上下分割／2カラム／直近3行、自動スクロール、直近 200 件保持）
  - `accounts.gdgs.jp` OIDC 認証・Organizer 権限認可・Ephemeral Token 発行 API
- **P1（拡張機能 / 実装済み）**
  - コントローラー（`/`）とプロジェクター向け表示画面（`/display`）の分離（`SubtitleTransport` 経由の `BroadcastChannelTransport` によるリアルタイム双方向同期、ホバー時文字サイズ調整／フルスクリーン切替）
  - 登壇タイトル・技術的背景・専門用語集（最大 4,000 文字）を事前入力し、`systemInstruction` および `customVocabulary`（最大 100 語）としてセッション開始時に反映・稼働中編集時の再接続適用フロー（`ContextDrawer`）
  - 将来拡張: 同一 `SubtitleTransport` インターフェースによる Durable Objects `WebSocketTransport`（別端末 URL 閲覧）への差し替えが可能

## 2. 採用技術スタックと選定理由

| 層 | 技術 | 選定理由 |
| --- | --- | --- |
| Web / SSR | React Router v7 + React 19 | `gdg-jp/gdgjp` モノレポ標準構成。認証ゲートと API ルートを単一 Worker に統合できる |
| UI / デザイン | `@gdgjp/design-system` + Tailwind CSS v4 | モノレポのデザインハーネス準拠。`--gdg-*` トークンによりダークテーマ高コントラストを確保 |
| 認証基盤 | `@gdgjp/gdg-lib` (`initializeRpAuth`) + `ACCOUNTS` Service Binding | `accounts.gdgs.jp` のライブクレーム（`organizer` ロール・即時失効）と `/dev/login` を共通利用可能 |
| 実行基盤 | Cloudflare Workers + D1（最小2テーブル） | モノレポ統一基盤。D1 は `user` / `oidc_session` のみ保持し字幕ログは永続化しない |
| 音声処理 | Web Audio API (`AudioWorklet`) | メインスレッドをブロックせず 16 kHz モノラル 16-bit PCM へ変換（`ScriptProcessorNode` 禁止） |
| AI 翻訳 | Gemini Live API (`v1beta` / `gemini-4-live-translate`) | 連続ストリーム翻訳・70言語以上対応・`TranslationConfig` 制御。`contextWindowCompression` と `sessionResumption` で長時間登壇に対応 |
| テスト | Vitest + Playwright + `@axe-core/playwright` | 単体・結合・A11y 自動検査をカバー |

## 3. 先行事例（Interpretab）から取り入れた工夫

- **コンパクト直近表示レイアウト**: 従来の「上下ペア」「2カラム」に加え、プロジェクター下部や配信オーバーレイでも見やすい「直近 3 行フォーカス表示」レイアウトを選択可能。
- **専門用語バイアス口**: P1 の `systemInstruction` に加え、`inputAudioTranscription.customVocabulary`（最大 100 語）を受け渡せるトークン発行契約を設計済み。
- **イベント特化による差別化**: Chrome 拡張の BYOK・音声読み上げではなく、Web アプリ＋Organizer 認証＋Ephemeral Token＋字幕専用表示（ハウリング防止）に特化。
