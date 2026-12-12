# システムフロー・認証シーケンス

## 1. 全体連携フロー（P0）

オペレーターの認証は Cloudflare Worker（`apps/live-translate`）と `ACCOUNTS` Service Binding 間で完結し、音声ストリーミングは Worker を中継せずブラウザから Gemini Live API へ直接接続します。

```mermaid
sequenceDiagram
    autonumber
    actor Op as オペレーター (Chrome/Edge)
    participant Worker as apps/live-translate Worker
    participant Accounts as apps/accounts (Service Binding)
    participant Gemini as Gemini Live API (v1beta)

    Op->>Worker: GET /
    Worker->>Accounts: gdg_sid + RPセッション検証 (getSessionUser / getFreshClaims)
    alt 未ログイン
        Worker-->>Op: 302 /signin -> accounts.gdgs.jp OIDC (PKCE)
    else Organizer / Admin 権限あり
        Worker-->>Op: コントローラー画面 HTML 返却
    end

    Op->>Op: 音声ソース選択 (マイク or 他タブ音声) & AudioWorklet 起動 (16kHz PCM)
    Op->>Worker: POST /api/auth/ephemeral-token (targetLanguageCode, echoTargetLanguage)
    Worker->>Accounts: ライブクレーム再検証 (organizer / isAdmin)
    Worker->>Gemini: POST /v1beta/auth_tokens (uses=1, bidiGenerateContentSetup ロック)
    Gemini-->>Worker: Ephemeral Token (auth_tokens/...)
    Worker-->>Op: { token, model, expireTime }

    Op->>Gemini: WSS BidiGenerateContentConstrained?access_token=...
    Gemini-->>Op: setupComplete
    loop 音声ストリーミング中
        Op->>Gemini: realtimeInput (audio/pcm;rate=16000)
        Gemini-->>Op: inputTranscription / outputTranscription / turnComplete
    end
```

## 2. 再接続・長時間稼働フロー

- **10 分接続境界への対応**: セッション開始時に `sessionResumption: {}` を有効化し、サーバーから受信した `SessionResumptionUpdate.newHandle` を保持します。`goAway` 受信時または再接続時にハンドルを引き継いで復帰します。
- **コンテキスト肥大化・課金抑制**: `contextWindowCompression`（`triggerTokens: 25000`, `slidingWindow.targetTokens: 8000`）をトークンロック設定に含め、長時間の勉強会でもトークン累積を抑えます。
- **異常切断時**: 指数バックオフで最大 3 回まで自動再接続（UI に `再接続中 (1/3)...` 表示）を行い、3 回失敗した場合はエラー種別に応じた日本語メッセージと手動再接続ボタンを表示します。

## 3. P1 画面分離・コンテキスト反映フロー

- **プロジェクター画面同期 (`/display`)**: コントローラー（`/`）と `/display` は `SubtitleTransport` インターフェース上の `BroadcastChannelTransport`（`gdg-live-translate:subtitles`）で接続されます。`/display` 開設時に `sync-request` を送信し、コントローラーが現在の字幕配列・表示設定・翻訳先言語・稼働状態を `state-snapshot` として返却します。文字サイズ変更は双方向に即時同期されます。
- **事前コンテキスト反映と再接続**: `ContextDrawer` で入力された登壇タイトル・背景説明・専門用語メモは `localStorage` に保存され、`systemInstruction`（4,000 文字以内）および `customVocabulary`（最大 100 語）として `POST /api/auth/ephemeral-token` と Gemini `setup` メッセージに含まれます。セッション稼働中に編集した場合は音声入力パイプラインを維持したまま WebSocket セッションのみ再接続して反映します。
