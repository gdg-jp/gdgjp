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

- **60 分上限・`goAway`**: `goAway` を受けたら新しいセッションを並行して開き、`setupComplete` 後に音声を切り替えます。旧セッションは `audioStreamEnd` 後、訳の残りを受け取ってから閉じます。
- **120 秒無通信切断**: 45 秒送信がなければ 0.1 秒の無音を送ります。1008 切断も再接続対象です。
- **異常切断時の再開**: `SessionResumptionUpdate` のハンドルで再開し、拒否されたら新規セッションにします。トークンの `expireTime` は 75 分です。
- **コンテキスト肥大化・課金抑制**: `contextWindowCompression`（`triggerTokens: 25000`, `slidingWindow.targetTokens: 8000`）をトークンロック設定に含め、長時間の勉強会でもトークン累積を抑えます。
- **異常切断時**: 指数バックオフで最大 3 回まで自動再接続（UI に `再接続中 (1/3)...` 表示）を行い、3 回失敗した場合はエラー種別に応じた日本語メッセージと手動再接続ボタンを表示します。

## 3. P1 画面分離・コンテキスト反映フロー

- **プロジェクター画面同期 (`/display`)**: コントローラー（`/`）と `/display` は `SubtitleTransport` インターフェース上の `BroadcastChannelTransport`（`gdg-live-translate:subtitles`）で接続されます。`/display` 開設時に `sync-request` を送信し、コントローラーが現在の字幕配列・表示設定・翻訳先言語・稼働状態を `state-snapshot` として返却します。文字サイズ変更や画面ごとの既定表示プリセット（`audienceDisplay.projectorView`）も即時反映されます。
- **事前コンテキスト反映と再接続**: `ContextDrawer` で入力された登壇タイトル・背景説明・専門用語メモは `localStorage` に保存され、`systemInstruction`（4,000 文字以内）および `customVocabulary`（最大 100 語）として `POST /api/auth/ephemeral-token` と Gemini `setup` メッセージに含まれます。セッション稼働中に編集した場合は音声入力パイプラインを維持したまま WebSocket セッションのみ再接続して反映します。

## 4. 省コスト VAD・一時停止／再開・双方向 Q&A・別端末共有フロー

- **無音時の音声送信抑制 (`VadGate`) と一時停止／再開**:
  - `TranslationSettingsSheet`（「設定」ボタンから起動）でリアルタイム音量メーターを確認しながらしきい値・余韻時間・長時間無音時の自動一時停止を調整できます。
  - 発話の語頭切れを防ぐため直近チャンクをプレロール保持（既定 5 チャンク = 500ms）し、無音余韻（既定 2.5 秒）経過後に `realtimeInput.audioStreamEnd: true` を送信してモデル側処理を休止させます。
  - ヘッダーの「一時停止／再開」ボタンではマイク／他タブ共有の `MediaStream` と `AudioWorklet` を維持したまま Gemini WebSocket のみを切断／再接続するため、共有ダイアログを再操作せずに即座に再開できます。
- **双方向（Q&A）モード (`DualDirectionTranslationManager`)**:
  - 設定で `双方向（Q&A）` を選ぶと、`languageA`（既定 `ja`）と `languageB`（既定 `en`）の 2 本の `GeminiLiveClient`（ともに `echoTargetLanguage: false`）を並列管理します。
  - **共通入力（自動切替）**: 1 本の入力音声を両方向へ送りつつ、一方のセッションが翻訳を開始・確定すると（`autoPauseOppositeDirection: true` 時）反対方向への音声転送を自動で休止し、沈黙や `turnComplete`、または未翻訳原文の蓄積時にプレロール付きで逆方向を復帰します。
  - **方向別に入力を分ける (`split`)**: 「`言語A` へ翻訳する入力」と「`言語B` へ翻訳する入力」それぞれに個別のマイクまたは他タブ音声を割り当て、2 つの独立した `AudioWorklet` パイプラインと独立 VAD ゲートから各セッションへ分離送信します（物理分離のため片側自動休止は無効化）。
- **複数マイク・他タブの同時入力（Web Audio ミキサー）**:
  - ヘッダー左上の「マイク入力」「他タブ音声」メニューから、開始前・稼働中を問わず複数のマイクチェック選択および複数タブ音声の事前追加／個別解除を行えます。
  - `startAudioWorkletPipeline` が複数 `MediaStreamAudioSourceNode` を同一の `AudioWorkletNode` 入力へ接続・加算ミックスし、一部ソースが切断されても残りの入力があればセッションを継続します。
- **別端末共有 (`SubtitleRoom` Durable Object + `/watch/:roomId`)**:
  - 設定シートの「別端末共有」タブで配信を開始すると、`POST /api/rooms` が一時 `roomId` と配信者トークンを発行し、コントローラーが `WebSocketRoomPublisher` 経由で差分を中継します。
  - 会場プロジェクター（`?mode=projector`）・登壇者モニター（`?mode=speaker`）・聴講者スマホ（`?mode=attendee`）それぞれの既定表示言語を独立設定でき、閲覧者端末側でも任意に表示言語と文字サイズを切り替えられます。`SubtitleRoom` は WebSocket Hibernation 対応かつ永続 DB を持たず、共有終了または 2 時間の無通信で `storage.deleteAll()` により完全消去されます。
