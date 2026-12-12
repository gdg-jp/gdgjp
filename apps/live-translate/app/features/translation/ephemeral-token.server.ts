import { requireOperatorApiAccess } from "~/features/auth/access.server";
import {
  DEFAULT_LIVE_TRANSLATE_MODEL,
  DEFAULT_TARGET_LANGUAGE,
  MAX_CUSTOM_VOCABULARY_ITEMS,
  MAX_CUSTOM_VOCABULARY_TERM_LENGTH,
  MAX_SYSTEM_INSTRUCTION_LENGTH,
  isSupportedTargetLanguage,
} from "./languages";

export interface EphemeralTokenRequestInput {
  targetLanguageCode: string;
  echoTargetLanguage: boolean;
  systemInstruction?: string;
  customVocabulary?: string[];
}

export interface EphemeralTokenResponsePayload {
  token: string;
  model: string;
  expireTime: string;
  newSessionExpireTime: string;
}

export type ParseTokenRequestResult =
  | { ok: true; value: EphemeralTokenRequestInput }
  | { ok: false; error: string };

export class EphemeralTokenUpstreamError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "EphemeralTokenUpstreamError";
  }
}

const AUTH_TOKENS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/auth_tokens";
const TOKEN_EXPIRE_MS = 30 * 60 * 1000;
const NEW_SESSION_EXPIRE_MS = 60 * 1000;
const MAX_REQUEST_BODY_BYTES = 32 * 1024;

function resolveExpectedOrigin(env: Pick<Env, "APP_URL">, request: Request): string {
  const configured = env.APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {}
  }
  return new URL(request.url).origin;
}

export function resolveLiveTranslateModel(env: Pick<Env, "GEMINI_LIVE_TRANSLATE_MODEL">): string {
  const configured = env.GEMINI_LIVE_TRANSLATE_MODEL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_LIVE_TRANSLATE_MODEL;
}

export function parseTokenRequestBody(body: unknown): ParseTokenRequestResult {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "リクエストボディは JSON オブジェクトである必要があります。" };
  }
  const record = body as Record<string, unknown>;

  const rawLanguage = record.targetLanguageCode ?? DEFAULT_TARGET_LANGUAGE;
  if (typeof rawLanguage !== "string" || !isSupportedTargetLanguage(rawLanguage)) {
    return { ok: false, error: "サポートされていない翻訳先言語コードです。" };
  }

  const rawEcho = record.echoTargetLanguage ?? false;
  if (typeof rawEcho !== "boolean") {
    return { ok: false, error: "echoTargetLanguage は真偽値で指定してください。" };
  }

  let systemInstruction: string | undefined;
  if (record.systemInstruction !== undefined) {
    if (typeof record.systemInstruction !== "string") {
      return { ok: false, error: "事前コンテキストは文字列で指定してください。" };
    }
    const trimmed = record.systemInstruction.trim();
    if (trimmed.length > MAX_SYSTEM_INSTRUCTION_LENGTH) {
      return {
        ok: false,
        error: `事前コンテキストは ${MAX_SYSTEM_INSTRUCTION_LENGTH} 文字以内で入力してください。`,
      };
    }
    if (trimmed.length > 0) {
      systemInstruction = trimmed;
    }
  }

  let customVocabulary: string[] | undefined;
  if (record.customVocabulary !== undefined) {
    if (!Array.isArray(record.customVocabulary)) {
      return { ok: false, error: "用語リストは文字列配列で指定してください。" };
    }
    if (record.customVocabulary.length > MAX_CUSTOM_VOCABULARY_ITEMS) {
      return {
        ok: false,
        error: `用語リストは ${MAX_CUSTOM_VOCABULARY_ITEMS} 件以内で指定してください。`,
      };
    }
    const normalized: string[] = [];
    for (const item of record.customVocabulary) {
      if (typeof item !== "string") {
        return { ok: false, error: "用語リストの要素は文字列である必要があります。" };
      }
      const trimmedItem = item.trim();
      if (trimmedItem.length === 0) continue;
      if (trimmedItem.length > MAX_CUSTOM_VOCABULARY_TERM_LENGTH) {
        return {
          ok: false,
          error: `用語は ${MAX_CUSTOM_VOCABULARY_TERM_LENGTH} 文字以内で指定してください。`,
        };
      }
      normalized.push(trimmedItem);
    }
    if (normalized.length > 0) {
      customVocabulary = normalized;
    }
  }

  return {
    ok: true,
    value: {
      targetLanguageCode: rawLanguage,
      echoTargetLanguage: rawEcho,
      systemInstruction,
      customVocabulary,
    },
  };
}

export async function issueEphemeralToken(
  env: Pick<Env, "GEMINI_API_KEY" | "GEMINI_LIVE_TRANSLATE_MODEL">,
  input: EphemeralTokenRequestInput,
  fetchImpl: typeof fetch = fetch,
  nowMs: number = Date.now(),
): Promise<EphemeralTokenResponsePayload> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new EphemeralTokenUpstreamError(503, "サーバーに GEMINI_API_KEY が設定されていません。");
  }

  const model = resolveLiveTranslateModel(env);
  const expireTime = new Date(nowMs + TOKEN_EXPIRE_MS).toISOString();
  const newSessionExpireTime = new Date(nowMs + NEW_SESSION_EXPIRE_MS).toISOString();

  const bidiGenerateContentSetup: Record<string, unknown> = {
    model: `models/${model}`,
    inputAudioTranscription: input.customVocabulary
      ? { customVocabulary: input.customVocabulary }
      : {},
    outputAudioTranscription: {},
    sessionResumption: {},
    contextWindowCompression: {
      triggerTokens: 25000,
      slidingWindow: { targetTokens: 8000 },
    },
    generationConfig: {
      responseModalities: ["AUDIO"],
      translationConfig: {
        targetLanguageCode: input.targetLanguageCode,
        echoTargetLanguage: input.echoTargetLanguage,
      },
    },
  };

  if (input.systemInstruction) {
    bidiGenerateContentSetup.systemInstruction = {
      parts: [{ text: input.systemInstruction }],
    };
  }

  const response = await fetchImpl(AUTH_TOKENS_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      uses: 1,
      expireTime,
      newSessionExpireTime,
      bidiGenerateContentSetup,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const status = response.status === 401 || response.status === 403 ? 502 : 503;
    throw new EphemeralTokenUpstreamError(
      status,
      `Gemini API トークン発行に失敗しました (HTTP ${response.status})。`,
    );
  }

  const data = (await response.json()) as {
    name?: unknown;
    expireTime?: unknown;
    newSessionExpireTime?: unknown;
  };
  if (typeof data.name !== "string" || data.name.length === 0) {
    throw new EphemeralTokenUpstreamError(
      502,
      "Gemini API から有効なトークンが返されませんでした。",
    );
  }

  return {
    token: data.name,
    model,
    expireTime: typeof data.expireTime === "string" ? data.expireTime : expireTime,
    newSessionExpireTime:
      typeof data.newSessionExpireTime === "string"
        ? data.newSessionExpireTime
        : newSessionExpireTime,
  };
}

export async function handleEphemeralTokenRequest(
  env: Env,
  request: Request,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ error: "POST メソッドのみ許可されています。" }, { status: 405 });
  }

  const secFetchSite = request.headers.get("Sec-Fetch-Site")?.toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return Response.json(
      { error: "クロスオリジンからのリクエストは許可されていません。" },
      { status: 403 },
    );
  }

  const originHeader = request.headers.get("Origin");
  if (originHeader) {
    const expectedOrigin = resolveExpectedOrigin(env, request);
    if (originHeader !== expectedOrigin) {
      return Response.json(
        { error: "許可されていないオリジンからのリクエストです。" },
        { status: 403 },
      );
    }
  }

  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return Response.json(
      { error: "Content-Type は application/json を指定してください。" },
      { status: 415 },
    );
  }

  try {
    await requireOperatorApiAccess(env, request);
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: "認証エラーが発生しました。" }, { status: 500 });
  }

  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
      return Response.json({ error: "リクエストサイズが大きすぎます。" }, { status: 413 });
    }
  }

  let body: unknown;
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BODY_BYTES) {
      return Response.json({ error: "リクエストサイズが大きすぎます。" }, { status: 413 });
    }
    body = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "JSON ボディを解析できませんでした。" }, { status: 400 });
  }

  const parsed = parseTokenRequestBody(body);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const payload = await issueEphemeralToken(env, parsed.value, fetchImpl);
    return Response.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof EphemeralTokenUpstreamError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json(
      { error: "トークン発行中に予期しないエラーが発生しました。" },
      { status: 503 },
    );
  }
}
