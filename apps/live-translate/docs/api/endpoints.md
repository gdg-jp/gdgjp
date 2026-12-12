# API エンドポイント仕様

## 1. Ephemeral Token 発行 API

### `POST /api/auth/ephemeral-token`

ログイン済みかつ操作権限（`isAdmin === true` またはいずれかの所属チャプターで `role === "organizer"`）を持つオペレーターに対して、Gemini Live API (`v1beta`) 用の単一セッション限定 Ephemeral Token を発行します。

#### 認可要件
- 有効な `gdg-lib` セッション Cookie + `ACCOUNTS` ライブクレーム検証が必須。
- 未ログイン: `401 Unauthorized` (`{ "error": "認証が必要です。" }`)
- 権限不足（Organizer 以外の Member / チャプター未所属）: `403 Forbidden` (`{ "error": "この操作にはオーガナイザー権限が必要です。" }`)

#### リクエストボディ（JSON）

```json
{
  "targetLanguageCode": "ja",
  "echoTargetLanguage": false,
  "systemInstruction": "任意の登壇背景・用語集（最大4000文字）",
  "customVocabulary": ["GDG", "Cloudflare Workers"]
}
```

| フィールド | 型 | 必須 | 制約 |
| --- | --- | --- | --- |
| `targetLanguageCode` | `string` | 任意（既定 `"ja"`） | サポート言語リスト（`ja`, `en` 等）に含まれる BCP-47 コード |
| `echoTargetLanguage` | `boolean` | 任意（既定 `false`） | 真偽値 |
| `systemInstruction` | `string` | 任意 | トリム後 0〜4,000 文字 |
| `customVocabulary` | `string[]` | 任意 | 最大 100 項目、各項目 1〜100 文字 |

#### レスポンス

- **200 OK**:
  ```json
  {
    "token": "auth_tokens/...",
    "model": "gemini-4-live-translate",
    "expireTime": "2026-12-12T03:30:00.000Z",
    "newSessionExpireTime": "2026-12-12T03:01:00.000Z"
  }
  ```
- **400 Bad Request**: 入力バリデーションエラー
- **503 Service Unavailable**: `GEMINI_API_KEY` 未設定、または Gemini 側発行失敗

#### サーバー側セキュリティロック（`bidiGenerateContentSetup`）
発行リクエスト時に `uses: 1` および `bidiGenerateContentSetup`（モデル、音声出力モダリティ、`translationConfig`、`sessionResumption`、`contextWindowCompression`、`systemInstruction`）をサーバー側で固定して Gemini API へ渡すため、クライアントからモデルや用途を改ざんできません。

---

## 2. 別端末共有ルーム API / WebSocket (`SubtitleRoom` Durable Object)

### `POST /api/rooms`

ログイン済み Organizer / Admin 向けに一時的な別端末共有ルームを作成し、`SUBTITLE_ROOM` Durable Object を初期化します。送信元保護のため `Sec-Fetch-Site` / `Origin` チェックおよび `Content-Type: application/json` 検証を行います。

- **認可**: `requireOperatorApiAccess` 必須（未認証 `401`、権限不足 `403`）
- **レスポンス (`201 Created`, `Cache-Control: no-store`)**:
  ```json
  {
    "roomId": "ランダムID (8〜32文字)",
    "publisherToken": "配信認証用シークレット (SHA-256ハッシュのみDOへ保存)"
  }
  ```

### `DELETE /api/rooms/:roomId`（`POST` も可）

共有ルームを即時終了し、接続中の全 WebSocket へ `room-closed` を通知したうえで `SubtitleRoom` 内の状態・アラーム・ストレージをすべて消去します。

- **認可**: `requireOperatorApiAccess` 必須、`roomId` 形式不正時は `400 Bad Request`
- **レスポンス (`200 OK`)**: `{ "ok": true }`

### `GET /ws/rooms/:roomId` (`Upgrade: websocket`)

`workers/app.ts` が直接 `SUBTITLE_ROOM.getByName(roomId)` へ中継する WebSocket エンドポイントです。

- `?role=publisher`: 接続後に `{ "type": "auth", "publisherToken": "..." }` を送信し、SHA-256 ハッシュが一致した場合のみ `{ "type": "auth-ok", "viewerCount": N }` を返却。以降の `SubtitleTransportMessage`（`state-snapshot` / `subtitle-upsert` / `subtitle-sync` / `display-settings` / `target-language` / `session-state` / `translation-config` / `active-direction` / `clear`）を全閲覧者へ配信します（`inputRouting` / `deviceId` 等の配信者固有入力デバイス情報はサニタイズ除外）。認証失敗時はコード `4001` で切断し、64 KB を超えるフレームには `{ "type": "error", "code": "payload-too-large", "maxBytes": 65536 }` を返します。
- `?role=viewer`（既定）: 認証不要の読み取り専用接続。未開設または終了済みのルームに対する接続は WebSocket 確立前に `404` で拒否されます。有効なルームでは接続直後に `state-snapshot`（64 KB を超える履歴がある場合は初期状態に続けて `subtitle-upsert` を分割送信）を受信し、終了時には `room-closed` 受信後にソケットをクローズします。クライアントからの送信メッセージはすべて無視されます。最終アクティビティから 2 時間経過すると `alarm()` により自動終了・ストレージ完全消去されます。

---

## 3. 認証・画面ルート一覧

| パス | 認証 | 役割 |
| --- | --- | --- |
| `GET /` | 要ログイン | コントローラー兼プレビュー画面（Organizer 以外は権限案内バナー表示） |
| `GET /display` | 公開 | 同一 PC 別ウィンドウ向けプロジェクター表示画面（`BroadcastChannel` 同期、非公開データ非保持） |
| `GET /watch/:roomId` | 公開 | 別端末向け読み取り専用字幕ビューアー（`?mode=attendee \| speaker \| projector`・表示言語独立切替対応） |
| `GET /signin` | 公開 | `/api/auth/signin` への安全リダイレクト |
| `GET /no-chapter` | 要ログイン | チャプター未所属時の案内ページ |
| `GET, POST /api/auth/*` | 公開 | `@gdgjp/gdg-lib` OIDC コールバック・サインイン処理 |
| `GET /auth/signout` | 公開 | RP-Initiated Logout |
| `GET /dev/login` | 開発専用 | ループバック環境限定の開発ログイン（本番は 404） |
