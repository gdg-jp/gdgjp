import { describe, expect, it, vi } from "vitest";
import {
  EphemeralTokenUpstreamError,
  issueEphemeralToken,
  parseTokenRequestBody,
  resolveLiveTranslateModel,
} from "./ephemeral-token.server";

describe("ephemeral token issuance", () => {
  it("uses GEMINI_LIVE_TRANSLATE_MODEL override when provided", () => {
    expect(resolveLiveTranslateModel({})).toBe("gemini-4-live-translate");
    expect(
      resolveLiveTranslateModel({
        GEMINI_LIVE_TRANSLATE_MODEL: "gemini-3.5-live-translate-preview",
      }),
    ).toBe("gemini-3.5-live-translate-preview");
  });

  it("T-17: rejects unsupported target languages and >4000-char systemInstruction", () => {
    expect(parseTokenRequestBody({ targetLanguageCode: "xx" })).toEqual({
      ok: false,
      error: "サポートされていない翻訳先言語コードです。",
    });
    expect(
      parseTokenRequestBody({
        targetLanguageCode: "ja",
        systemInstruction: "a".repeat(4001),
      }),
    ).toEqual({
      ok: false,
      error: "事前コンテキストは 4000 文字以内で入力してください。",
    });
    expect(
      parseTokenRequestBody({
        targetLanguageCode: "en",
        echoTargetLanguage: true,
        systemInstruction: "  GDG Osaka  ",
        customVocabulary: ["Cloudflare", "  "],
      }),
    ).toEqual({
      ok: true,
      value: {
        targetLanguageCode: "en",
        echoTargetLanguage: true,
        systemInstruction: "GDG Osaka",
        customVocabulary: ["Cloudflare"],
      },
    });

    for (const code of ["ko", "zh-Hant", "fr", "pt-BR", "nb"]) {
      expect(parseTokenRequestBody({ targetLanguageCode: code })).toEqual({
        ok: true,
        value: {
          targetLanguageCode: code,
          echoTargetLanguage: false,
          systemInstruction: undefined,
          customVocabulary: undefined,
        },
      });
    }
  });

  it("T-15: mints a locked v1beta ephemeral token with bidiGenerateContentSetup", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        name: "auth_tokens/locked-token-123",
      }),
    );

    const result = await issueEphemeralToken(
      {
        GEMINI_API_KEY: "test-gemini-key",
        GEMINI_LIVE_TRANSLATE_MODEL: "gemini-4-live-translate",
      },
      {
        targetLanguageCode: "ja",
        echoTargetLanguage: false,
        systemInstruction: "Kubernetes keynote",
        customVocabulary: ["Kubernetes", "Wrangler"],
      },
      fetchMock as unknown as typeof fetch,
      Date.UTC(2026, 11, 12, 0, 0, 0),
    );

    expect(result.token).toBe("auth_tokens/locked-token-123");
    expect(result.model).toBe("gemini-4-live-translate");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/auth_tokens");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-gemini-key");

    const payload = JSON.parse(String(init.body));
    expect(payload.uses).toBe(1);
    expect(payload.bidiGenerateContentSetup).toMatchObject({
      model: "models/gemini-4-live-translate",
      inputAudioTranscription: { customVocabulary: ["Kubernetes", "Wrangler"] },
      outputAudioTranscription: {},
      generationConfig: {
        responseModalities: ["AUDIO"],
        translationConfig: {
          targetLanguageCode: "ja",
          echoTargetLanguage: false,
        },
      },
      systemInstruction: {
        parts: [{ text: "Kubernetes keynote" }],
      },
    });
  });

  it("fails with 503 when GEMINI_API_KEY is missing", async () => {
    await expect(
      issueEphemeralToken({}, { targetLanguageCode: "ja", echoTargetLanguage: false }),
    ).rejects.toBeInstanceOf(EphemeralTokenUpstreamError);
  });
});
