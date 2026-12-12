import type { SessionAuthCredential } from "./auth-provider";

const WS_BASE = "wss://generativelanguage.googleapis.com/ws";

export interface LiveSetupOptions {
  model: string;
  targetLanguageCode: string;
  echoTargetLanguage: boolean;
  systemInstruction?: string;
  customVocabulary?: string[];
  resumptionHandle?: string;
}

export type ParsedServerEvent =
  | { type: "setup-complete" }
  | {
      type: "server-content";
      inputTranscription?: string;
      interimInputTranscription?: string;
      outputTranscription?: string;
      turnComplete: boolean;
      generationComplete: boolean;
      interrupted: boolean;
    }
  | {
      type: "session-resumption-update";
      newHandle: string;
      resumable: boolean;
    }
  | {
      type: "go-away";
      timeLeft?: string;
    };

export function buildWebSocketUrl(credential: SessionAuthCredential): string {
  if (credential.kind === "ephemeral-token") {
    return `${WS_BASE}/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(credential.token)}`;
  }
  return `${WS_BASE}/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(credential.apiKey)}`;
}

export function buildSetupMessage(options: LiveSetupOptions): Record<string, unknown> {
  const setup: Record<string, unknown> = {
    model: `models/${options.model}`,
    inputAudioTranscription:
      options.customVocabulary && options.customVocabulary.length > 0
        ? { customVocabulary: options.customVocabulary }
        : {},
    outputAudioTranscription: {},
    sessionResumption: options.resumptionHandle ? { handle: options.resumptionHandle } : {},
    contextWindowCompression: {
      triggerTokens: 25000,
      slidingWindow: { targetTokens: 8000 },
    },
    generationConfig: {
      responseModalities: ["AUDIO"],
      translationConfig: {
        targetLanguageCode: options.targetLanguageCode,
        echoTargetLanguage: options.echoTargetLanguage,
      },
    },
  };

  if (options.systemInstruction && options.systemInstruction.trim().length > 0) {
    setup.systemInstruction = {
      parts: [{ text: options.systemInstruction.trim() }],
    };
  }

  return { setup };
}

export function buildRealtimeAudioMessage(base64Pcm: string): Record<string, unknown> {
  return {
    realtimeInput: {
      audio: {
        mimeType: "audio/pcm;rate=16000",
        data: base64Pcm,
      },
    },
  };
}

export function buildAudioStreamEndMessage(): Record<string, unknown> {
  return {
    realtimeInput: {
      audioStreamEnd: true,
    },
  };
}

export function parseServerMessage(raw: string): ParsedServerEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const message = parsed as Record<string, unknown>;

  if (message.setupComplete !== undefined) {
    return { type: "setup-complete" };
  }

  const resumption = message.sessionResumptionUpdate as Record<string, unknown> | undefined;
  if (resumption && typeof resumption.newHandle === "string" && resumption.newHandle.length > 0) {
    return {
      type: "session-resumption-update",
      newHandle: resumption.newHandle,
      resumable: resumption.resumable !== false,
    };
  }

  const goAway = message.goAway as Record<string, unknown> | undefined;
  if (goAway) {
    return {
      type: "go-away",
      timeLeft: typeof goAway.timeLeft === "string" ? goAway.timeLeft : undefined,
    };
  }

  const serverContent = message.serverContent as Record<string, unknown> | undefined;
  if (!serverContent) {
    return null;
  }

  const inputTranscription = extractTranscriptText(serverContent.inputTranscription);
  const interimInputTranscription = extractTranscriptText(serverContent.interimInputTranscription);
  const outputTranscription = extractTranscriptText(serverContent.outputTranscription);

  return {
    type: "server-content",
    inputTranscription,
    interimInputTranscription,
    outputTranscription,
    turnComplete: serverContent.turnComplete === true,
    generationComplete: serverContent.generationComplete === true,
    interrupted: serverContent.interrupted === true,
  };
}

function extractTranscriptText(value: unknown): string | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const text = (value as Record<string, unknown>).text;
  return typeof text === "string" && text.length > 0 ? text : undefined;
}
