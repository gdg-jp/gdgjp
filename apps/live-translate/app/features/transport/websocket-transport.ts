import { delay } from "@gdgjp/gdg-lib/timing";
import type { SocketFactory, SocketLike } from "~/features/translation/client";
import {
  type SubtitleSyncState,
  type SubtitleTransportMessage,
  isSubtitleTransportMessage,
} from "./transport";

export type RoomConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "closed"
  | "error";

const SOCKET_OPEN = 1;
const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 1000;

function defaultSocketFactory(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

export function buildRoomWebSocketUrl(
  originUrl: string,
  roomId: string,
  role: "publisher" | "viewer",
): string {
  const url = new URL(`/ws/rooms/${encodeURIComponent(roomId)}`, originUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("role", role);
  return url.toString();
}

function decodeEventPayload(data: unknown): string | null {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  return null;
}

export interface RoomPublisherCallbacks {
  onStatusChange?: (status: RoomConnectionStatus) => void;
  onViewerCountChange?: (count: number) => void;
  onSyncRequest?: () => SubtitleSyncState | null;
  onError?: (code: string, maxBytes?: number) => void;
}

export class WebSocketRoomPublisher {
  private socket: SocketLike | null = null;
  private authenticated = false;
  private closed = false;
  private abortController: AbortController | null = null;
  private reconnectAttempt = 0;
  private lastSnapshot: SubtitleSyncState | null = null;

  constructor(
    private readonly wsUrl: string,
    private readonly publisherToken: string,
    private readonly callbacks: RoomPublisherCallbacks = {},
    private readonly socketFactory: SocketFactory = defaultSocketFactory,
    private readonly baseBackoffMs: number = BASE_BACKOFF_MS,
  ) {}

  start(initialSnapshot?: SubtitleSyncState): void {
    this.closed = false;
    if (initialSnapshot) {
      this.lastSnapshot = initialSnapshot;
    }
    this.abortController?.abort();
    this.abortController = new AbortController();
    this.callbacks.onStatusChange?.("connecting");
    this.openConnection();
  }

  publish(message: SubtitleTransportMessage): void {
    if (message.type === "state-snapshot") {
      this.lastSnapshot = message.state;
    }
    if (!this.socket || !this.authenticated || this.socket.readyState !== SOCKET_OPEN) {
      return;
    }
    this.socket.send(JSON.stringify(message));
  }

  close(): void {
    this.closed = true;
    this.authenticated = false;
    this.abortController?.abort();
    this.abortController = null;
    if (this.socket) {
      this.socket.close(1000, "publisher-close");
      this.socket = null;
    }
    this.callbacks.onStatusChange?.("closed");
  }

  private openConnection(): void {
    if (this.closed) return;
    const socket = this.socketFactory(this.wsUrl);
    this.socket = socket;
    this.authenticated = false;

    const handleOpen = () => {
      if (this.closed || this.socket !== socket) return;
      socket.send(
        JSON.stringify({
          type: "auth",
          publisherToken: this.publisherToken,
        }),
      );
    };

    const handleMessage = (rawEvent: unknown) => {
      if (this.closed || this.socket !== socket) return;
      const text = decodeEventPayload((rawEvent as { data?: unknown })?.data);
      if (!text) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return;
      }
      const record = parsed as {
        type?: unknown;
        count?: unknown;
        viewerCount?: unknown;
        code?: unknown;
        maxBytes?: unknown;
      } | null;
      if (!record || typeof record.type !== "string") return;

      if (record.type === "auth-ok") {
        this.authenticated = true;
        this.reconnectAttempt = 0;
        this.callbacks.onStatusChange?.("connected");
        if (typeof record.viewerCount === "number") {
          this.callbacks.onViewerCountChange?.(record.viewerCount);
        }
        const snapshot = this.callbacks.onSyncRequest?.() ?? this.lastSnapshot;
        if (snapshot) {
          this.publish({ type: "state-snapshot", state: snapshot });
        }
        return;
      }

      if (record.type === "viewer-count" && typeof record.count === "number") {
        this.callbacks.onViewerCountChange?.(record.count);
        return;
      }

      if (record.type === "error") {
        this.callbacks.onError?.(
          typeof record.code === "string" ? record.code : "unknown",
          typeof record.maxBytes === "number" ? record.maxBytes : undefined,
        );
        return;
      }

      if (record.type === "room-closed") {
        this.closed = true;
        this.authenticated = false;
        socket.close(1000, "room-closed");
        if (this.socket === socket) {
          this.socket = null;
        }
        this.callbacks.onStatusChange?.("closed");
      }
    };

    const handleClose = (rawEvent: unknown) => {
      if (this.socket === socket) {
        this.socket = null;
      }
      this.authenticated = false;
      if (this.closed) return;
      const code = (rawEvent as { code?: unknown })?.code;
      if (code === 4001) {
        this.closed = true;
        this.callbacks.onStatusChange?.("error");
        return;
      }
      void this.reconnect();
    };

    socket.addEventListener("open", handleOpen);
    socket.addEventListener("message", handleMessage);
    socket.addEventListener("close", handleClose);
    socket.addEventListener("error", () => {});
  }

  private async reconnect(): Promise<void> {
    if (this.closed) return;
    if (this.reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
      this.callbacks.onStatusChange?.("error");
      return;
    }
    this.reconnectAttempt += 1;
    this.callbacks.onStatusChange?.("reconnecting");
    try {
      await delay(
        this.baseBackoffMs * 2 ** (this.reconnectAttempt - 1),
        this.abortController?.signal,
      );
    } catch {
      return;
    }
    if (!this.closed) {
      this.openConnection();
    }
  }
}

export interface RoomViewerCallbacks {
  onStatusChange?: (status: RoomConnectionStatus) => void;
  onMessage: (message: SubtitleTransportMessage) => void;
  onRoomClosed?: () => void;
}

export class WebSocketRoomViewer {
  private socket: SocketLike | null = null;
  private closed = false;
  private abortController: AbortController | null = null;
  private reconnectAttempt = 0;

  constructor(
    private readonly wsUrl: string,
    private readonly callbacks: RoomViewerCallbacks,
    private readonly socketFactory: SocketFactory = defaultSocketFactory,
    private readonly baseBackoffMs: number = BASE_BACKOFF_MS,
  ) {}

  start(): void {
    this.closed = false;
    this.abortController?.abort();
    this.abortController = new AbortController();
    this.callbacks.onStatusChange?.("connecting");
    this.openConnection();
  }

  close(): void {
    this.closed = true;
    this.abortController?.abort();
    this.abortController = null;
    if (this.socket) {
      this.socket.close(1000, "viewer-close");
      this.socket = null;
    }
    this.callbacks.onStatusChange?.("closed");
  }

  private openConnection(): void {
    if (this.closed) return;
    const socket = this.socketFactory(this.wsUrl);
    this.socket = socket;

    const handleOpen = () => {
      if (this.closed || this.socket !== socket) return;
      this.reconnectAttempt = 0;
      this.callbacks.onStatusChange?.("connected");
    };

    const handleMessage = (rawEvent: unknown) => {
      if (this.closed || this.socket !== socket) return;
      const text = decodeEventPayload((rawEvent as { data?: unknown })?.data);
      if (!text) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return;
      }
      const record = parsed as { type?: unknown } | null;
      if (record?.type === "room-closed") {
        this.closed = true;
        socket.close(1000, "room-closed");
        if (this.socket === socket) {
          this.socket = null;
        }
        this.callbacks.onStatusChange?.("closed");
        this.callbacks.onRoomClosed?.();
        return;
      }
      if (isSubtitleTransportMessage(parsed)) {
        this.callbacks.onMessage(parsed);
      }
    };

    const handleClose = (rawEvent: unknown) => {
      if (this.socket === socket) {
        this.socket = null;
      }
      if (this.closed) return;
      const code = (rawEvent as { code?: unknown })?.code;
      if (code === 1000) {
        this.closed = true;
        this.callbacks.onStatusChange?.("closed");
        this.callbacks.onRoomClosed?.();
        return;
      }
      void this.reconnect();
    };

    socket.addEventListener("open", handleOpen);
    socket.addEventListener("message", handleMessage);
    socket.addEventListener("close", handleClose);
    socket.addEventListener("error", () => {});
  }

  private async reconnect(): Promise<void> {
    if (this.closed) return;
    if (this.reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
      this.callbacks.onStatusChange?.("error");
      return;
    }
    this.reconnectAttempt += 1;
    this.callbacks.onStatusChange?.("reconnecting");
    try {
      await delay(
        this.baseBackoffMs * 2 ** (this.reconnectAttempt - 1),
        this.abortController?.signal,
      );
    } catch {
      return;
    }
    if (!this.closed) {
      this.openConnection();
    }
  }
}
