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

## 2. 認証・画面ルート一覧

| パス | 認証 | 役割 |
| --- | --- | --- |
| `GET /` | 要ログイン | コントローラー兼プレビュー画面（Organizer 以外は権限案内バナー表示） |
| `GET /signin` | 公開 | `/api/auth/signin` への安全リダイレクト |
| `GET /no-chapter` | 要ログイン | チャプター未所属時の案内ページ |
| `GET, POST /api/auth/*` | 公開 | `@gdgjp/gdg-lib` OIDC コールバック・サインイン処理 |
| `GET /auth/signout` | 公開 | RP-Initiated Logout |
| `GET /dev/login` | 開発専用 | ループバック環境限定の開発ログイン（本番は 404） |
