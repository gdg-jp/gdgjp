import { delay } from "@gdgjp/gdg-lib/timing";
import { pcmBufferToBase64 } from "~/features/audio/pcm";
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
const MAX_HANDOVER_ATTEMPTS = 3;
const HANDOVER_RETRY_MS = 3000;
const DRAIN_MS = 8000;
const KEEPALIVE_CHECK_MS = 15_000;
const KEEPALIVE_IDLE_MS = 45_000;
const KEEPALIVE_SILENCE_BYTES = 3200;

export interface GeminiLiveClientTiming {
  baseBackoffMs: number;
  handoverRetryMs: number;
  drainMs: number;
  keepaliveCheckMs: number;
  keepaliveIdleMs: number;
  now: () => number;
}

const DEFAULT_TIMING: GeminiLiveClientTiming = {
  baseBackoffMs: BASE_BACKOFF_MS,
  handoverRetryMs: HANDOVER_RETRY_MS,
  drainMs: DRAIN_MS,
  keepaliveCheckMs: KEEPALIVE_CHECK_MS,
  keepaliveIdleMs: KEEPALIVE_IDLE_MS,
  now: () => Date.now(),
};

let keepaliveSilenceChunk: string | null = null;

function getKeepaliveSilenceChunk(): string {
  keepaliveSilenceChunk ??= pcmBufferToBase64(new ArrayBuffer(KEEPALIVE_SILENCE_BYTES));
  return keepaliveSilenceChunk;
}

function defaultSocketFactory(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

export function classifyCloseError(
  code: number,
  reason: string,
): {
  kind: "auth" | "rate-limit" | "network";
  message: string;
  retryable: boolean;
} {
  const normalized = reason.toLowerCase();
  if (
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

type ConnectionRole = "active" | "standby" | "draining" | "retired";

interface LiveConnection {
  socket: SocketLike;
  role: ConnectionRole;
  ready: boolean;
  resumed: boolean;
}

function isRetired(connection: LiveConnection): boolean {
  return connection.role === "retired";
}

export class GeminiLiveClient implements TranslationClient {
  private active: LiveConnection | null = null;
  private standby: LiveConnection | null = null;
  private draining = new Set<LiveConnection>();
  private stoppedManually = true;
  private abortController: AbortController | null = null;
  private options: TranslationClientStartOptions | null = null;
  private resumptionHandle: string | undefined;
  private reconnectAttempt = 0;
  private handoverAttempt = 0;
  private lastClientMessageAt = 0;
  private readonly timing: GeminiLiveClientTiming;

  constructor(
    private readonly authProvider: SessionAuthProvider,
    private readonly socketFactory: SocketFactory = defaultSocketFactory,
    timing: number | Partial<GeminiLiveClientTiming> = {},
  ) {
    this.timing = {
      ...DEFAULT_TIMING,
      ...(typeof timing === "number" ? { baseBackoffMs: timing } : timing),
    };
  }

  async start(options: TranslationClientStartOptions): Promise<void> {
    this.stop();
    this.stoppedManually = false;
    this.options = options;
    this.reconnectAttempt = 0;
    this.handoverAttempt = 0;
    this.resumptionHandle = undefined;
    this.abortController = new AbortController();

    options.callbacks.onStatusChange("connecting");
    void this.runKeepalive(this.abortController.signal);
    await this.openConnection("active", false);
  }

  sendAudioChunk(base64Pcm: string): void {
    this.sendToActive(buildRealtimeAudioMessage(base64Pcm));
  }

  sendAudioStreamEnd(): void {
    this.sendToActive(buildAudioStreamEndMessage());
  }

  stop(): void {
    this.stoppedManually = true;
    this.abortController?.abort();
    this.abortController = null;
    for (const connection of [this.active, this.standby, ...this.draining]) {
      if (connection) this.retire(connection, "client-stop");
    }
    this.active = null;
    this.standby = null;
    this.draining.clear();
    this.options?.callbacks.onStatusChange("idle");
  }

  private sendToActive(message: Record<string, unknown>): void {
    const connection = this.active;
    if (!connection?.ready || connection.socket.readyState !== SOCKET_OPEN) {
      return;
    }
    connection.socket.send(JSON.stringify(message));
    this.lastClientMessageAt = this.timing.now();
  }

  private retire(connection: LiveConnection, reason: string): void {
    connection.role = "retired";
    connection.ready = false;
    if (connection.socket.readyState !== 3) {
      connection.socket.close(1000, reason);
    }
  }

  private async runKeepalive(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        await delay(this.timing.keepaliveCheckMs, signal);
      } catch {
        return;
      }
      if (this.stoppedManually || !this.active?.ready) continue;
      if (this.timing.now() - this.lastClientMessageAt >= this.timing.keepaliveIdleMs) {
        this.sendAudioChunk(getKeepaliveSilenceChunk());
      }
    }
  }

  private async openConnection(role: "active" | "standby", resume: boolean): Promise<void> {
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
      if (role === "standby") {
        void this.retryHandover();
        return;
      }
      const isAuth =
        error instanceof SessionAuthError && (error.status === 401 || error.status === 403);
      const message = error instanceof Error ? error.message : "認証情報の取得に失敗しました。";
      currentOptions.callbacks.onStatusChange("error", message);
      currentOptions.callbacks.onError(message, isAuth ? "auth" : "network");
      return;
    }

    if (this.stoppedManually) return;

    const resumptionHandle = resume ? this.resumptionHandle : undefined;
    const connection: LiveConnection = {
      socket: this.socketFactory(buildWebSocketUrl(credential)),
      role,
      ready: false,
      resumed: Boolean(resumptionHandle),
    };
    if (role === "active") {
      this.active = connection;
    } else {
      this.standby = connection;
    }
    const { socket } = connection;

    const handleOpen = () => {
      if (this.stoppedManually || connection.role === "retired") return;
      const setupPayload = buildSetupMessage({
        model: credential.model,
        targetLanguageCode: currentOptions.targetLanguageCode,
        echoTargetLanguage: currentOptions.echoTargetLanguage,
        systemInstruction: currentOptions.systemInstruction,
        customVocabulary: currentOptions.customVocabulary,
        resumptionHandle,
      });
      socket.send(JSON.stringify(setupPayload));
      this.lastClientMessageAt = this.timing.now();
    };

    const handleMessage = async (rawEvent: unknown) => {
      if (this.stoppedManually || connection.role === "retired") return;
      const data = (rawEvent as { data?: unknown })?.data;
      let text: string | null = null;
      if (typeof data === "string") {
        text = data;
      } else if (data instanceof Blob) {
        text = await data.text();
      } else if (data instanceof ArrayBuffer) {
        text = new TextDecoder().decode(data);
      }
      if (!text || isRetired(connection)) return;

      const parsed = parseServerMessage(text);
      if (!parsed) return;

      if (parsed.type === "setup-complete") {
        connection.ready = true;
        if (connection.role === "standby") {
          this.promoteStandby(connection);
          return;
        }
        if (connection.role === "active") {
          this.reconnectAttempt = 0;
          currentOptions.callbacks.onStatusChange("connected");
        }
        return;
      }

      if (parsed.type === "session-resumption-update") {
        if (parsed.resumable && connection.role === "active") {
          this.resumptionHandle = parsed.newHandle;
        }
        return;
      }

      if (parsed.type === "go-away") {
        if (connection.role === "active") {
          this.beginHandover();
        }
        return;
      }

      if (
        parsed.type === "server-content" &&
        (connection.role === "active" || connection.role === "draining")
      ) {
        currentOptions.callbacks.onTranscription({
          sourceText: parsed.inputTranscription,
          interimSourceText: parsed.interimInputTranscription,
          translatedText: parsed.outputTranscription,
          isFinal: parsed.turnComplete || parsed.generationComplete,
        });
      }
    };

    const handleClose = (rawEvent: unknown) => {
      const previousRole = connection.role;
      const wasReady = connection.ready;
      connection.role = "retired";
      connection.ready = false;
      socket.removeEventListener("open", handleOpen);
      socket.removeEventListener("message", handleMessage);
      socket.removeEventListener("close", handleClose);
      if (this.stoppedManually) return;

      if (previousRole === "draining") {
        this.draining.delete(connection);
        return;
      }
      if (previousRole === "standby") {
        if (this.standby === connection) this.standby = null;
        void this.retryHandover();
        return;
      }
      if (previousRole !== "active" || this.active !== connection) return;
      this.active = null;

      if (connection.resumed && !wasReady) {
        this.resumptionHandle = undefined;
      }

      if (this.standby?.ready) {
        this.promoteStandby(this.standby);
        return;
      }

      const closeEvent = (rawEvent ?? {}) as { code?: unknown; reason?: unknown };
      const code = typeof closeEvent.code === "number" ? closeEvent.code : 1006;
      const reason = typeof closeEvent.reason === "string" ? closeEvent.reason : "";

      const classified = classifyCloseError(code, reason);
      if (!classified.retryable) {
        this.discardStandby();
        currentOptions.callbacks.onStatusChange("error", classified.message);
        currentOptions.callbacks.onError(classified.message, classified.kind);
        return;
      }

      if (this.standby) {
        return;
      }
      void this.attemptReconnect(classified.kind, classified.message);
    };

    socket.addEventListener("open", handleOpen);
    socket.addEventListener("message", handleMessage);
    socket.addEventListener("close", handleClose);
  }

  private beginHandover(): void {
    if (this.standby || this.stoppedManually) return;
    this.handoverAttempt = 1;
    this.resumptionHandle = undefined;
    void this.openConnection("standby", false);
  }

  private async retryHandover(): Promise<void> {
    if (this.stoppedManually) return;
    if (!this.active) {
      this.discardStandby();
      void this.attemptReconnect();
      return;
    }
    if (this.handoverAttempt >= MAX_HANDOVER_ATTEMPTS) return;
    this.handoverAttempt += 1;
    try {
      await delay(this.timing.handoverRetryMs, this.abortController?.signal);
    } catch {
      return;
    }
    if (this.stoppedManually || this.standby) return;
    if (!this.active) {
      void this.attemptReconnect();
      return;
    }
    await this.openConnection("standby", false);
  }

  private discardStandby(): void {
    if (!this.standby) return;
    const standby = this.standby;
    this.standby = null;
    this.retire(standby, "handover-cancelled");
  }

  private promoteStandby(connection: LiveConnection): void {
    const previous = this.active;
    this.standby = null;
    connection.role = "active";
    this.active = connection;
    this.reconnectAttempt = 0;
    this.handoverAttempt = 0;
    this.options?.callbacks.onStatusChange("connected");

    if (!previous || previous.role !== "active") return;
    previous.role = "draining";
    this.draining.add(previous);
    if (previous.ready && previous.socket.readyState === SOCKET_OPEN) {
      previous.socket.send(JSON.stringify(buildAudioStreamEndMessage()));
    }
    void this.closeAfterDrain(previous);
  }

  private async closeAfterDrain(connection: LiveConnection): Promise<void> {
    try {
      await delay(this.timing.drainMs, this.abortController?.signal);
    } catch {
      return;
    }
    if (connection.role !== "draining") return;
    this.draining.delete(connection);
    this.retire(connection, "handover-complete");
  }

  private async attemptReconnect(
    errorKind: "auth" | "rate-limit" | "network" = "network",
    fallbackMessage = "Gemini Live API との接続が切断されました。",
  ): Promise<void> {
    const currentOptions = this.options;
    if (!currentOptions || this.stoppedManually || this.active) return;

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

    const waitMs = this.timing.baseBackoffMs * 2 ** (attempt - 1);
    try {
      await delay(waitMs, this.abortController?.signal);
    } catch {
      return;
    }

    if (this.stoppedManually || this.active) return;
    await this.openConnection("active", Boolean(this.resumptionHandle));
  }
}
