import { describe, expect, it } from "vitest";
import {
  buildAudioStreamEndMessage,
  buildRealtimeAudioMessage,
  buildSetupMessage,
  buildWebSocketUrl,
  parseServerMessage,
} from "./protocol";

describe("gemini live protocol helpers", () => {
  it("builds constrained WebSocket URL for ephemeral token and key URL for api-key", () => {
    expect(
      buildWebSocketUrl({
        kind: "ephemeral-token",
        token: "auth_tokens/abc+123",
        model: "gemini-4-live-translate",
      }),
    ).toContain("BidiGenerateContentConstrained?access_token=auth_tokens%2Fabc%2B123");

    expect(
      buildWebSocketUrl({
        kind: "api-key",
        apiKey: "secret-key",
        model: "gemini-4-live-translate",
      }),
    ).toContain("BidiGenerateContent?key=secret-key");
  });

  it("builds setup message with translationConfig, transcription, and compression", () => {
    const message = buildSetupMessage({
      model: "gemini-4-live-translate",
      targetLanguageCode: "en",
      echoTargetLanguage: true,
      systemInstruction: "GDG DevFest keynote",
      customVocabulary: ["Cloudflare", "Gemini"],
      resumptionHandle: "resume-123",
    });

    expect(message).toEqual({
      setup: {
        model: "models/gemini-4-live-translate",
        inputAudioTranscription: { customVocabulary: ["Cloudflare", "Gemini"] },
        outputAudioTranscription: {},
        sessionResumption: { handle: "resume-123" },
        contextWindowCompression: {
          triggerTokens: 25000,
          slidingWindow: { targetTokens: 8000 },
        },
        generationConfig: {
          responseModalities: ["AUDIO"],
          translationConfig: {
            targetLanguageCode: "en",
            echoTargetLanguage: true,
          },
        },
        systemInstruction: {
          parts: [{ text: "GDG DevFest keynote" }],
        },
      },
    });
  });

  it("builds 16kHz PCM realtime audio frames and parses server messages", () => {
    expect(buildRealtimeAudioMessage("AAAA")).toEqual({
      realtimeInput: {
        audio: {
          mimeType: "audio/pcm;rate=16000",
          data: "AAAA",
        },
      },
    });

    expect(buildAudioStreamEndMessage()).toEqual({
      realtimeInput: {
        audioStreamEnd: true,
      },
    });

    expect(parseServerMessage(JSON.stringify({ setupComplete: {} }))).toEqual({
      type: "setup-complete",
    });

    expect(
      parseServerMessage(
        JSON.stringify({
          serverContent: {
            inputTranscription: { text: "Hello" },
            outputTranscription: { text: "こんにちは" },
            turnComplete: true,
          },
        }),
      ),
    ).toEqual({
      type: "server-content",
      inputTranscription: "Hello",
      interimInputTranscription: undefined,
      outputTranscription: "こんにちは",
      turnComplete: true,
      generationComplete: false,
      interrupted: false,
    });
  });
});
