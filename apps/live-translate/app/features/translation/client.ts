import { delay } from "@gdgjp/gdg-lib/timing";
import type {
  SessionAuthCredential,
  SessionAuthProvider,
  SessionAuthRequest,
} from "./auth-provider";
import { SessionAuthError } from "./auth-provider";
import {
  buildAudioStreamEndMessage,
  buildRealtimeAudioMessage,
  buildSetupMessage,
  buildWebSocketUrl,
  parseServerMessage,
} from "./protocol";

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "paused"
  | "error";

export interface TranscriptionDelta {
  sourceText?: string;
  interimSourceText?: string;
  translatedText?: string;
  isFinal: boolean;
}

export interface TranslationClientCallbacks {
  onStatusChange: (status: ConnectionStatus, detail?: string) => void;
  onTranscription: (delta: TranscriptionDelta) => void;
  onError: (message: string, kind: "auth" | "rate-limit" | "network") => void;
}

export interface TranslationClientStartOptions extends SessionAuthRequest {
  callbacks: TranslationClientCallbacks;
}

export interface TranslationClient {
  start: (options: TranslationClientStartOptions) => Promise<void>;
  sendAudioChunk: (base64Pcm: string) => void;
  sendAudioStreamEnd?: () => void;
  stop: () => void;
}

export interface SocketLike {
  readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  addEventListener: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener: (type: string, listener: (event: unknown) => void) => void;
}

export type SocketFactory = (url: string) => SocketLike;

const SOCKET_OPEN = 1;
const MAX_RECONNECT_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 1000;

function defaultSocketFactory(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

function classifyCloseError(
  code: number,
  reason: string,
): {
  kind: "auth" | "rate-limit" | "network";
  message: string;
  retryable: boolean;
} {
  const normalized = reason.toLowerCase();
  if (
    code === 1008 ||
    code === 4001 ||
    code === 4003 ||
    normalized.includes("api key") ||
    normalized.includes("token") ||
    normalized.includes("auth") ||
    normalized.includes("permission")
  ) {
    return {
      kind: "auth",
      message: "API 認証に失敗しました。ログイン状態または権限を確認して再接続してください。",
      retryable: false,
    };
  }
  if (
    code === 1013 ||
    normalized.includes("429") ||
    normalized.includes("quota") ||
    normalized.includes("rate") ||
    normalized.includes("resource_exhausted")
  ) {
    return {
      kind: "rate-limit",
      message:
        "Gemini API の利用上限（レート制限）に達しました。少し待ってから再接続してください。",
      retryable: true,
    };
  }
  return {
    kind: "network",
    message: "Gemini Live API との接続が切断されました。通信状況を確認して再接続してください。",
    retryable: true,
  };
}

export class GeminiLiveClient implements TranslationClient {
  private socket: SocketLike | null = null;
  private setupReady = false;
  private stoppedManually = true;
  private abortController: AbortController | null = null;
  private options: TranslationClientStartOptions | null = null;
  private resumptionHandle: string | undefined;
  private reconnectAttempt = 0;

  constructor(
    private readonly authProvider: SessionAuthProvider,
    private readonly socketFactory: SocketFactory = defaultSocketFactory,
    private readonly baseBackoffMs: number = BASE_BACKOFF_MS,
  ) {}

  async start(options: TranslationClientStartOptions): Promise<void> {
    this.stop();
    this.stoppedManually = false;
    this.options = options;
    this.reconnectAttempt = 0;
    this.resumptionHandle = undefined;
    this.abortController = new AbortController();

    options.callbacks.onStatusChange("connecting");
    await this.openConnection(false);
  }

  sendAudioChunk(base64Pcm: string): void {
    if (!this.socket || !this.setupReady || this.socket.readyState !== SOCKET_OPEN) {
      return;
    }
    this.socket.send(JSON.stringify(buildRealtimeAudioMessage(base64Pcm)));
  }

  sendAudioStreamEnd(): void {
    if (!this.socket || !this.setupReady || this.socket.readyState !== SOCKET_OPEN) {
      return;
    }
    this.socket.send(JSON.stringify(buildAudioStreamEndMessage()));
  }

  stop(): void {
    this.stoppedManually = true;
    this.setupReady = false;
    this.abortController?.abort();
    this.abortController = null;
    if (this.socket) {
      this.socket.close(1000, "client-stop");
      this.socket = null;
    }
    this.options?.callbacks.onStatusChange("idle");
  }

  private async openConnection(isReconnect: boolean): Promise<void> {
    const currentOptions = this.options;
    if (!currentOptions || this.stoppedManually) return;

    let credential: SessionAuthCredential;
    try {
      credential = await this.authProvider.getSessionCredential({
        targetLanguageCode: currentOptions.targetLanguageCode,
        echoTargetLanguage: currentOptions.echoTargetLanguage,
        systemInstruction: currentOptions.systemInstruction,
        customVocabulary: currentOptions.customVocabulary,
      });
    } catch (error) {
      if (this.stoppedManually) return;
      const isAuth =
        error instanceof SessionAuthError && (error.status === 401 || error.status === 403);
      const message = error instanceof Error ? error.message : "認証情報の取得に失敗しました。";
      currentOptions.callbacks.onStatusChange("error", message);
      currentOptions.callbacks.onError(message, isAuth ? "auth" : "network");
      return;
    }

    if (this.stoppedManually) return;

    const url = buildWebSocketUrl(credential);
    const socket = this.socketFactory(url);
    this.socket = socket;
    this.setupReady = false;

    const handleOpen = () => {
      if (this.stoppedManually || this.socket !== socket) return;
      const setupPayload = buildSetupMessage({
        model: credential.model,
        targetLanguageCode: currentOptions.targetLanguageCode,
        echoTargetLanguage: currentOptions.echoTargetLanguage,
        systemInstruction: currentOptions.systemInstruction,
        customVocabulary: currentOptions.customVocabulary,
        resumptionHandle: isReconnect ? this.resumptionHandle : undefined,
      });
      socket.send(JSON.stringify(setupPayload));
    };

    const handleMessage = async (rawEvent: unknown) => {
      if (this.stoppedManually || this.socket !== socket) return;
      const data = (rawEvent as { data?: unknown })?.data;
      let text: string | null = null;
      if (typeof data === "string") {
        text = data;
      } else if (data instanceof Blob) {
        text = await data.text();
      } else if (data instanceof ArrayBuffer) {
        text = new TextDecoder().decode(data);
      }
      if (!text) return;

      const parsed = parseServerMessage(text);
      if (!parsed) return;

      if (parsed.type === "setup-complete") {
        this.setupReady = true;
        this.reconnectAttempt = 0;
        currentOptions.callbacks.onStatusChange("connected");
        return;
      }

      if (parsed.type === "session-resumption-update") {
        if (parsed.resumable) {
          this.resumptionHandle = parsed.newHandle;
        }
        return;
      }

      if (parsed.type === "go-away") {
        if (this.resumptionHandle && !this.stoppedManually) {
          socket.close(1000, "go-away-reconnect");
        }
        return;
      }

      if (parsed.type === "server-content") {
        currentOptions.callbacks.onTranscription({
          sourceText: parsed.inputTranscription,
          interimSourceText: parsed.interimInputTranscription,
          translatedText: parsed.outputTranscription,
          isFinal: parsed.turnComplete || parsed.generationComplete,
        });
      }
    };

    const handleClose = (rawEvent: unknown) => {
      if (this.socket === socket) {
        this.socket = null;
      }
      this.setupReady = false;
      if (this.stoppedManually) return;

      const closeEvent = (rawEvent ?? {}) as { code?: unknown; reason?: unknown };
      const code = typeof closeEvent.code === "number" ? closeEvent.code : 1006;
      const reason = typeof closeEvent.reason === "string" ? closeEvent.reason : "";

      if (code === 1000 && reason === "go-away-reconnect") {
        void this.attemptReconnect(true);
        return;
      }

      const classified = classifyCloseError(code, reason);
      if (!classified.retryable) {
        currentOptions.callbacks.onStatusChange("error", classified.message);
        currentOptions.callbacks.onError(classified.message, classified.kind);
        return;
      }

      void this.attemptReconnect(false, classified.kind, classified.message);
    };

    const handleError = () => {
      if (this.stoppedManually || this.socket !== socket) return;
    };

    socket.addEventListener("open", handleOpen);
    socket.addEventListener("message", handleMessage);
    socket.addEventListener("close", handleClose);
    socket.addEventListener("error", handleError);
  }

  private async attemptReconnect(
    immediateResumption: boolean,
    errorKind: "auth" | "rate-limit" | "network" = "network",
    fallbackMessage = "Gemini Live API との接続が切断されました。",
  ): Promise<void> {
    const currentOptions = this.options;
    if (!currentOptions || this.stoppedManually) return;

    if (immediateResumption) {
      currentOptions.callbacks.onStatusChange("reconnecting", "セッションを再開中...");
      await this.openConnection(true);
      return;
    }

    if (this.reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
      currentOptions.callbacks.onStatusChange("error", fallbackMessage);
      currentOptions.callbacks.onError(fallbackMessage, errorKind);
      return;
    }

    this.reconnectAttempt += 1;
    const attempt = this.reconnectAttempt;
    currentOptions.callbacks.onStatusChange(
      "reconnecting",
      `再接続中 (${attempt}/${MAX_RECONNECT_ATTEMPTS})...`,
    );

    const waitMs = this.baseBackoffMs * 2 ** (attempt - 1);
    try {
      await delay(waitMs, this.abortController?.signal);
    } catch {
      return;
    }

    if (this.stoppedManually) return;
    await this.openConnection(Boolean(this.resumptionHandle));
  }
}
