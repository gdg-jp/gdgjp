import { DurableObject } from "cloudflare:workers";
import { MAX_SUBTITLE_ENTRIES } from "../app/features/subtitles/types";
import {
  type SubtitleSyncState,
  isSubtitleSyncState,
  isSubtitleTransportMessage,
} from "../app/features/transport/transport";

const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
const VIEWER_TAG = "viewer";
const PUBLISHER_TAG = "publisher";

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const ROOM_META_KEY = "room-meta";
const ROOM_SNAPSHOT_KEY = "room-snapshot";

interface PersistedRoomMeta {
  publisherTokenHash: string;
  closed: boolean;
  lastActivityAt: number;
}

function isPersistedRoomMeta(value: unknown): value is PersistedRoomMeta {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.publisherTokenHash === "string" &&
    record.publisherTokenHash.length === 64 &&
    typeof record.closed === "boolean" &&
    typeof record.lastActivityAt === "number"
  );
}

export class SubtitleRoom extends DurableObject<Env> {
  private publisherTokenHash: string | null = null;
  private snapshot: SubtitleSyncState | null = null;
  private closed = true;
  private lastActivityAt = 0;
  private hydrated = false;
  private readonly authenticatedPublishers = new Set<WebSocket>();

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname.endsWith("/init")) {
      const body = (await request.json().catch(() => null)) as {
        publisherTokenHash?: unknown;
        snapshot?: unknown;
      } | null;
      if (
        !body ||
        typeof body.publisherTokenHash !== "string" ||
        body.publisherTokenHash.length !== 64 ||
        !isSubtitleSyncState(body.snapshot)
      ) {
        return Response.json({ error: "invalid_init" }, { status: 400 });
      }
      this.publisherTokenHash = body.publisherTokenHash;
      this.snapshot = {
        ...body.snapshot,
        entries: body.snapshot.entries.slice(-MAX_SUBTITLE_ENTRIES),
      };
      this.closed = false;
      this.lastActivityAt = Date.now();
      this.hydrated = true;
      await this.ctx.storage.put(ROOM_META_KEY, {
        publisherTokenHash: this.publisherTokenHash,
        closed: false,
        lastActivityAt: this.lastActivityAt,
      } satisfies PersistedRoomMeta);
      await this.ctx.storage.put(ROOM_SNAPSHOT_KEY, this.snapshot);
      await this.ctx.storage.setAlarm(this.lastActivityAt + ROOM_IDLE_TTL_MS);
      return Response.json({ ok: true });
    }

    if (request.method === "POST" && url.pathname.endsWith("/close")) {
      await this.closeRoom();
      return Response.json({ ok: true });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    await this.hydrate();
    await this.expireIfStale();

    const role = url.searchParams.get("role") === PUBLISHER_TAG ? PUBLISHER_TAG : VIEWER_TAG;
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [role]);

    if (role === VIEWER_TAG) {
      if (this.closed || !this.snapshot) {
        this.safeSend(server, JSON.stringify({ type: "room-closed" }));
      } else {
        this.safeSend(server, JSON.stringify({ type: "state-snapshot", state: this.snapshot }));
      }
      this.broadcastViewerCount();
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, rawMessage: ArrayBuffer | string): Promise<void> {
    await this.hydrate();
    await this.expireIfStale();
    if (this.closed || !this.publisherTokenHash) {
      this.safeSend(ws, JSON.stringify({ type: "room-closed" }));
      this.safeClose(ws, 1000, "room-closed");
      return;
    }

    const text =
      typeof rawMessage === "string"
        ? rawMessage
        : new TextDecoder().decode(new Uint8Array(rawMessage));
    if (new TextEncoder().encode(text).byteLength > MAX_WS_PAYLOAD_BYTES) {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }

    if (this.ctx.getTags(ws).includes(VIEWER_TAG)) {
      return;
    }

    if (!this.ctx.getTags(ws).includes(PUBLISHER_TAG)) {
      return;
    }

    if (!this.isPublisherAuthenticated(ws)) {
      const record = parsed as { type?: unknown; publisherToken?: unknown } | null;
      if (
        !record ||
        record.type !== "auth" ||
        typeof record.publisherToken !== "string" ||
        record.publisherToken.length === 0
      ) {
        this.safeClose(ws, 4001, "unauthorized");
        return;
      }
      const presentedHash = await sha256Hex(record.publisherToken);
      if (!constantTimeEqualHex(presentedHash, this.publisherTokenHash)) {
        this.safeClose(ws, 4001, "unauthorized");
        return;
      }
      this.authenticatedPublishers.add(ws);
      ws.serializeAttachment?.({ authenticated: true });
      this.lastActivityAt = Date.now();
      await this.persistMeta();
      await this.ctx.storage.setAlarm(this.lastActivityAt + ROOM_IDLE_TTL_MS);
      this.safeSend(
        ws,
        JSON.stringify({
          type: "auth-ok",
          viewerCount: this.ctx.getWebSockets(VIEWER_TAG).length,
        }),
      );
      return;
    }

    if (!isSubtitleTransportMessage(parsed)) {
      return;
    }

    if (parsed.type === "sync-request") {
      if (this.snapshot) {
        this.safeSend(ws, JSON.stringify({ type: "state-snapshot", state: this.snapshot }));
      }
      return;
    }

    this.lastActivityAt = Date.now();
    this.applyToSnapshot(parsed);
    await this.persistMeta();
    if (this.snapshot) {
      await this.ctx.storage.put(ROOM_SNAPSHOT_KEY, this.snapshot);
    }
    await this.ctx.storage.setAlarm(this.lastActivityAt + ROOM_IDLE_TTL_MS);
    const serialized = JSON.stringify(parsed);
    for (const viewer of this.ctx.getWebSockets(VIEWER_TAG)) {
      this.safeSend(viewer, serialized);
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    await this.hydrate();
    this.authenticatedPublishers.delete(ws);
    this.safeClose(ws, code, reason);
    this.broadcastViewerCount();
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.hydrate();
    this.authenticatedPublishers.delete(ws);
    this.safeClose(ws, 1011, "socket-error");
    this.broadcastViewerCount();
  }

  override async alarm(): Promise<void> {
    await this.hydrate();
    await this.closeRoom();
  }

  private async hydrate(): Promise<void> {
    if (this.hydrated) return;
    const [meta, snapshot] = await Promise.all([
      this.ctx.storage.get<PersistedRoomMeta>(ROOM_META_KEY),
      this.ctx.storage.get<SubtitleSyncState>(ROOM_SNAPSHOT_KEY),
    ]);
    if (isPersistedRoomMeta(meta) && !meta.closed && isSubtitleSyncState(snapshot)) {
      this.publisherTokenHash = meta.publisherTokenHash;
      this.closed = false;
      this.lastActivityAt = meta.lastActivityAt;
      this.snapshot = snapshot;
    } else {
      this.publisherTokenHash = null;
      this.closed = true;
      this.lastActivityAt = 0;
      this.snapshot = null;
    }
    this.hydrated = true;
  }

  private async persistMeta(): Promise<void> {
    if (!this.publisherTokenHash) return;
    await this.ctx.storage.put(ROOM_META_KEY, {
      publisherTokenHash: this.publisherTokenHash,
      closed: this.closed,
      lastActivityAt: this.lastActivityAt,
    } satisfies PersistedRoomMeta);
  }

  private isPublisherAuthenticated(ws: WebSocket): boolean {
    if (this.authenticatedPublishers.has(ws)) return true;
    const attachment = ws.deserializeAttachment?.() as { authenticated?: unknown } | null;
    if (attachment?.authenticated === true) {
      this.authenticatedPublishers.add(ws);
      return true;
    }
    return false;
  }

  private async expireIfStale(nowMs: number = Date.now()): Promise<void> {
    if (!this.closed && this.lastActivityAt > 0 && nowMs - this.lastActivityAt > ROOM_IDLE_TTL_MS) {
      await this.closeRoom();
    }
  }

  private applyToSnapshot(
    message: ReturnType<typeof isSubtitleTransportMessage> extends never ? never : unknown,
  ): void {
    if (!this.snapshot || !isSubtitleTransportMessage(message)) return;
    switch (message.type) {
      case "state-snapshot":
        this.snapshot = {
          ...message.state,
          entries: message.state.entries.slice(-MAX_SUBTITLE_ENTRIES),
        };
        break;
      case "subtitle-sync":
        this.snapshot = {
          ...this.snapshot,
          entries: message.entries.slice(-MAX_SUBTITLE_ENTRIES),
        };
        break;
      case "display-settings":
        this.snapshot = {
          ...this.snapshot,
          settings: message.settings,
        };
        break;
      case "target-language":
        this.snapshot = {
          ...this.snapshot,
          targetLanguageCode: message.targetLanguageCode,
        };
        break;
      case "session-state":
        this.snapshot = {
          ...this.snapshot,
          isRunning: message.isRunning,
          ...(message.connectionStatus ? { connectionStatus: message.connectionStatus } : {}),
        };
        break;
      case "translation-config":
        this.snapshot = {
          ...this.snapshot,
          bidirectional: message.bidirectional,
          audienceDisplay: message.audienceDisplay,
        };
        break;
      case "active-direction":
        this.snapshot = {
          ...this.snapshot,
          activeDirection: message.direction,
        };
        break;
      case "clear":
        this.snapshot = {
          ...this.snapshot,
          entries: [],
        };
        break;
    }
  }

  private async closeRoom(): Promise<void> {
    this.closed = true;
    this.snapshot = null;
    this.publisherTokenHash = null;
    this.lastActivityAt = 0;
    this.hydrated = true;
    this.authenticatedPublishers.clear();
    const payload = JSON.stringify({ type: "room-closed" });
    for (const socket of this.ctx.getWebSockets()) {
      this.safeSend(socket, payload);
      this.safeClose(socket, 1000, "room-closed");
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private broadcastViewerCount(): void {
    const count = this.ctx.getWebSockets(VIEWER_TAG).length;
    const payload = JSON.stringify({ type: "viewer-count", count });
    for (const publisher of this.ctx.getWebSockets(PUBLISHER_TAG)) {
      if (this.isPublisherAuthenticated(publisher)) {
        this.safeSend(publisher, payload);
      }
    }
  }

  private safeSend(ws: WebSocket, payload: string): void {
    try {
      ws.send(payload);
    } catch {}
  }

  private safeClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {}
  }
}
