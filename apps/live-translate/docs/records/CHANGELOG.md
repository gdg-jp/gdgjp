# 変更履歴・設計決定記録 (CHANGELOG / ADR)

## [0.5.0] - 2026-12-13
### Changed
- 運営画面を上部バーと下部ドックに分け、音声・言語・開始と停止を下部、表示設定を「表示」ポップオーバーにまとめた。
- 「参加者用ページ」「会場ディスプレイ」を常に表示し、QR・コピー・QR 保存をダイアログで行う。共有は開いたときと翻訳開始時に自動で始める。
- 「2カラム」表示を、1 つの発言とその訳を同じ行に並べる対訳表にした。分量の差で左右の列が上下にずれなくなる。幅 768px 以下では行の中で上下に並べる。
- 原文の文字サイズを訳と同じにした。原文と訳は太さと濃さで見分ける。
### Added
- 下部ドックに翻訳時間・送った音声の長さ・有料枠での料金の目安を表示する。
- 「用語・概要」で名前・専門用語をチップで（最大 25 語）、訳し方を対訳で（最大 50 組）登録できる。保存形式は従来の `glossaryText` のまま。
- 会場ディスプレイ（`/watch/:roomId?mode=projector`）に、字幕が始まる前は参加者用ページの QR を出す。文字サイズを `size` / `layout` クエリで保持する。
- 字幕欄・用語設定の文言を平易な言葉に改めた。

### Fixed
- 双方向モードで英語の発言に日本語訳が付かなかった問題を修正。音声を常に両方のセッションへ送り、訳を返した側だけを表示する。`autoPauseOppositeDirection` は廃止（ADR: 実機では片側休止中に言語が切り替わると反対側へ音声が届かなかった）。
- 日本語の原文に入る余分な空白を除き、言語の違う原文が反対側の列に混ざらないようにした。

## [0.4.1] - 2026-12-12

### Fixed
- 無音が 120 秒続くと 1008 で切断され、認証エラー扱いで翻訳が止まっていた問題を修正（無音キープアライブ・1008 の再接続）。
- 60 分上限の `goAway` で新セッションへ切り替えるようにした。
- 一時トークンの `expireTime` を 30 分から 75 分に延長（30 分で送信が拒否されるため）。
- 双方向モードで原文が両方の列に重複して出ていた問題を修正。原文は訳を返したセッションのものだけを使う。

### Changed
- 双方向モードは言語 A・B の列を固定し、原文を話された言語の列に薄く、訳をもう一方の列に表示する。
- 既定を双方向（日本語 ⇄ 英語）・左右 2 列にした。

## [0.4.0] - 2026-12-12

### Added
- **複数マイク・他タブ音声の同時ミックス入力**: ヘッダー左上のマルチ選択 UI（「マイク入力」「他タブ音声」ポップオーバー）から、翻訳開始前でも複数本のマイクと複数タブ音声を事前選択・事前接続でき、稼働中のライブ追加／個別切断にも対応。`startAudioWorkletPipeline` が複数 `MediaStream` を同一 `AudioWorklet` でリアルタイム合成。
- **双方向 Q&A の方向別入力分割 (`inputRouting: "split"`)**: 「言語 A 向け入力」と「言語 B 向け入力」それぞれに独立したマイクまたは他タブ音声を割り当てて分離処理できるよう拡張（例: オンライン英語配信タブ→日本語、会場質問マイク→英語）。

## [0.3.0] - 2026-12-12

### Added
- **省コスト VAD（無音送信抑制）と音声キャプチャ維持の一時停止／再開**: `VadGate`（プレロール・余韻ホールド・`realtimeInput.audioStreamEnd`・長時間無音自動一時停止）と、AudioWorklet/MediaStream を維持したまま Gemini WebSocket のみを切断／再接続する「一時停止／再開」操作、およびリアルタイム入力レベル確認付きの `TranslationSettingsSheet` を実装。
- **双方向（Q&A）モードと自動片側停止**: `DualDirectionTranslationManager` により `languageA` / `languageB` の並列セッションを管理し、発話中の反対方向自動休止・言語切替時の即時復帰・画面別デフォルト表示（運営／プロジェクター／登壇者／参加者）に対応。
- **Yoyo-Translate 型 別端末リアルタイム共有 (`/watch/:roomId`)**: `SubtitleRoom` Durable Object（WebSocket Hibernation 対応・永続 DB なし・2 時間無通信自動消去）・`/api/rooms`・`/ws/rooms/:roomId`・QR コード共有 UI を実装。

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

#### ADR-005: 省コスト VAD・双方向 Q&A・エフェメラル `SubtitleRoom` Durable Object の採用
- **決定**: (1) 無音送信抑制は欠落ゼロを最優先にプレロール + 余韻ホールド + `audioStreamEnd` 方式を採り、音声キャプチャを維持したまま WebSocket のみ切断する一時停止／再開を実装する。(2) 双方向 Q&A は 2 本の `gemini-4-live-translate` セッション並列化＋アクティブ方向の反対側自動休止とする。(3) 別端末配信には永続 DB を使わず WebSocket Hibernation 対応の一時 Durable Object（`SubtitleRoom`、2 時間無通信アラームで全消去）を採用する。
- **理由**: 長尺トークや日英交代の Q&A でも語頭切れや取りこぼしを防ぎつつ課金を抑制し、さらにプロジェクター・登壇者・参加者端末ごとの独立した字幕閲覧をプライバシー保護（非永続・閲覧者匿名・配信者トークン分離）と両立して実現するため。
