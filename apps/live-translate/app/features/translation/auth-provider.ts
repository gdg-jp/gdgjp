export type SessionAuthCredential =
  | {
      kind: "ephemeral-token";
      token: string;
      model: string;
      expireTime?: string;
    }
  | {
      kind: "api-key";
      apiKey: string;
      model: string;
    };

export interface SessionAuthRequest {
  targetLanguageCode: string;
  echoTargetLanguage: boolean;
  systemInstruction?: string;
  customVocabulary?: string[];
}

export interface SessionAuthProvider {
  getSessionCredential: (request: SessionAuthRequest) => Promise<SessionAuthCredential>;
}

export class SessionAuthError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SessionAuthError";
  }
}

export class EphemeralTokenAuthProvider implements SessionAuthProvider {
  constructor(private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {}

  async getSessionCredential(request: SessionAuthRequest): Promise<SessionAuthCredential> {
    const response = await this.fetchImpl("/api/auth/ephemeral-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      let message = "認証トークンの取得に失敗しました。";
      try {
        const body = (await response.json()) as { error?: unknown };
        if (typeof body.error === "string" && body.error.length > 0) {
          message = body.error;
        }
      } catch {}
      throw new SessionAuthError(response.status, message);
    }

    const payload = (await response.json()) as {
      token?: unknown;
      model?: unknown;
      expireTime?: unknown;
    };
    if (typeof payload.token !== "string" || typeof payload.model !== "string") {
      throw new SessionAuthError(502, "サーバーから有効なトークン形式が返されませんでした。");
    }

    return {
      kind: "ephemeral-token",
      token: payload.token,
      model: payload.model,
      expireTime: typeof payload.expireTime === "string" ? payload.expireTime : undefined,
    };
  }
}

export class LocalApiKeyAuthProvider implements SessionAuthProvider {
  constructor(
    private readonly getApiKey: () => string,
    private readonly model: string,
  ) {}

  async getSessionCredential(): Promise<SessionAuthCredential> {
    const apiKey = this.getApiKey().trim();
    if (!apiKey) {
      throw new SessionAuthError(400, "Gemini API キーを入力してください。");
    }
    return {
      kind: "api-key",
      apiKey,
      model: this.model,
    };
  }
}
