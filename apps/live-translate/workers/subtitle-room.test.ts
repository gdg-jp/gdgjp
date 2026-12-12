import {
  FakeDurableObjectStorage,
  fakeDurableObjectState,
} from "@gdgjp/gdg-lib/testing/durable-object";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubtitleSyncState } from "../app/features/transport/transport";
import { SubtitleRoom } from "./subtitle-room";

vi.mock("cloudflare:workers", async () => {
  return (await import("@gdgjp/gdg-lib/testing/durable-object")).cloudflareWorkersModule;
});

class MockWebSocket {
  sent: string[] = [];
  closed: Array<{ code?: number; reason?: string }> = [];
  private attachment: unknown = null;

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number, reason?: string) {
    this.closed.push({ code, reason });
  }

  serializeAttachment(value: unknown) {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment() {
    return this.attachment;
  }
}

class FakeWebSocketPair {
  0: MockWebSocket;
  1: MockWebSocket;

  constructor() {
    this[0] = new MockWebSocket();
    this[1] = new MockWebSocket();
  }
}

function createHibernationHarness() {
  const storage = new FakeDurableObjectStorage();
  const baseState = fakeDurableObjectState(storage);
  const sockets: Array<{ ws: MockWebSocket; tags: string[] }> = [];

  const ctx = {
    ...baseState,
    acceptWebSocket(ws: WebSocket, tags: string[] = []) {
      sockets.push({ ws: ws as unknown as MockWebSocket, tags });
    },
    getWebSockets(tag?: string) {
      return sockets
        .filter((entry) => !tag || entry.tags.includes(tag))
        .map((entry) => entry.ws) as unknown as WebSocket[];
    },
    getTags(ws: WebSocket) {
      const found = sockets.find((entry) => (entry.ws as unknown as WebSocket) === ws);
      return found ? found.tags : [];
    },
  } as unknown as DurableObjectState;

  return { storage, ctx, sockets };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const INITIAL_SNAPSHOT: SubtitleSyncState = {
  entries: [],
  settings: {
    filterMode: "both",
    layoutMode: "stacked",
    fontSizePx: 32,
    autoScroll: true,
  },
  targetLanguageCode: "ja",
  isRunning: false,
};

const origResponse = globalThis.Response;

const FakeWebSocketResponse = new Proxy(origResponse, {
  construct(target, args, newTarget) {
    const init = args[1] as { status?: number; webSocket?: unknown } | undefined;
    if (init?.status === 101) {
      return { status: 101, ok: true, webSocket: init.webSocket };
    }
    return Reflect.construct(target, args, newTarget);
  },
});

describe("SubtitleRoom Durable Object", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocketPair", FakeWebSocketPair);
    vi.stubGlobal("Response", FakeWebSocketResponse);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("initializes ephemeral room, relays publisher subtitles, survives hibernation, and wipes on close", async () => {
    const { storage, ctx, sockets } = createHibernationHarness();
    const env = {} as Env;
    const publisherToken = "publisher-secret-123";
    const publisherTokenHash = await sha256Hex(publisherToken);

    const room = new SubtitleRoom(ctx, env);
    const initRes = await room.fetch(
      new Request("https://room.internal/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publisherTokenHash,
          snapshot: INITIAL_SNAPSHOT,
        }),
      }),
    );
    expect(initRes.status).toBe(200);
    expect(await storage.getAlarm()).not.toBeNull();

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=viewer", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const viewerSocket = sockets[0]?.ws;
    expect(viewerSocket?.sent).toHaveLength(1);
    expect(JSON.parse(viewerSocket?.sent[0] ?? "{}")).toEqual({
      type: "state-snapshot",
      state: INITIAL_SNAPSHOT,
    });

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=publisher", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const badPublisherSocket = sockets[1]?.ws as unknown as WebSocket;
    await room.webSocketMessage(
      badPublisherSocket,
      JSON.stringify({ type: "auth", publisherToken: "wrong-token" }),
    );
    expect(sockets[1]?.ws.closed).toEqual([{ code: 4001, reason: "unauthorized" }]);

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=publisher", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const pubWs = sockets[2]?.ws as unknown as WebSocket;
    await room.webSocketMessage(pubWs, JSON.stringify({ type: "auth", publisherToken }));
    expect(JSON.parse(sockets[2]?.ws.sent[0] ?? "{}")).toEqual({
      type: "auth-ok",
      viewerCount: 1,
    });

    const viewerCountBefore = viewerSocket?.sent.length ?? 0;
    await room.webSocketMessage(
      viewerSocket as unknown as WebSocket,
      JSON.stringify({ type: "clear" }),
    );
    expect(viewerSocket?.sent).toHaveLength(viewerCountBefore);

    const hibernatedRoom = new SubtitleRoom(ctx, env);
    const deltaMessage = {
      type: "subtitle-sync",
      entries: [
        {
          id: "sub-1",
          timestamp: 1000,
          sourceText: "Hi there",
          translatedText: "こんにちは",
          targetLanguageCode: "ja",
          isFinal: true,
        },
      ],
    };
    await hibernatedRoom.webSocketMessage(pubWs, JSON.stringify(deltaMessage));
    expect(JSON.parse(viewerSocket?.sent.at(-1) ?? "{}")).toEqual(deltaMessage);

    await hibernatedRoom.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=viewer", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const lateViewer = sockets[3]?.ws;
    const lateSnapshot = JSON.parse(lateViewer?.sent[0] ?? "{}") as {
      type: string;
      state: SubtitleSyncState;
    };
    expect(lateSnapshot.type).toBe("state-snapshot");
    expect(lateSnapshot.state.entries).toHaveLength(1);
    expect(lateSnapshot.state.entries[0]?.translatedText).toBe("こんにちは");

    await hibernatedRoom.alarm();
    expect(JSON.parse(viewerSocket?.sent.at(-1) ?? "{}")).toEqual({ type: "room-closed" });
    expect(await storage.getAlarm()).toBeNull();
    expect((await storage.list()).size).toBe(0);
  });

  it("rejects WebSocket connections to uninitialized or closed rooms with 404 before acceptWebSocket", async () => {
    const { ctx, sockets } = createHibernationHarness();
    const env = {} as Env;
    const room = new SubtitleRoom(ctx, env);

    const missingViewerRes = await room.fetch(
      new Request("https://room.internal/ws/rooms/unknown1?role=viewer", {
        headers: { Upgrade: "websocket" },
      }),
    );
    expect(missingViewerRes.status).toBe(404);
    expect(sockets).toHaveLength(0);

    const publisherTokenHash = await sha256Hex("secret-token");
    await room.fetch(
      new Request("https://room.internal/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publisherTokenHash, snapshot: INITIAL_SNAPSHOT }),
      }),
    );
    await room.fetch(new Request("https://room.internal/close", { method: "POST" }));

    const closedViewerRes = await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=viewer", {
        headers: { Upgrade: "websocket" },
      }),
    );
    expect(closedViewerRes.status).toBe(404);
    expect(sockets).toHaveLength(0);
  });

  it("strips inputRouting and deviceId on init, translation-config relay, and state-snapshot", async () => {
    const { ctx, sockets } = createHibernationHarness();
    const env = {} as Env;
    const publisherToken = "pub-secret-sanitize";
    const publisherTokenHash = await sha256Hex(publisherToken);
    const room = new SubtitleRoom(ctx, env);

    const dirtyInitSnapshot: SubtitleSyncState = {
      ...INITIAL_SNAPSHOT,
      bidirectional: {
        mode: "bidirectional",
        languageA: "ja",
        languageB: "en",
        autoPauseOppositeDirection: true,
        inputRouting: "split",
        inputToA: { source: "mic", deviceId: "private-mic-a" },
        inputToB: { source: "tab", deviceId: "private-tab-b" },
      },
    };

    await room.fetch(
      new Request("https://room.internal/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publisherTokenHash, snapshot: dirtyInitSnapshot }),
      }),
    );

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=viewer", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const viewerWs = sockets[0]?.ws;
    expect(viewerWs?.sent[0]).not.toContain("private-mic-a");
    expect(viewerWs?.sent[0]).not.toContain("inputRouting");

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=publisher", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const pubWs = sockets[1]?.ws as unknown as WebSocket;
    await room.webSocketMessage(pubWs, JSON.stringify({ type: "auth", publisherToken }));
    await room.webSocketMessage(
      pubWs,
      JSON.stringify({
        type: "translation-config",
        bidirectional: dirtyInitSnapshot.bidirectional,
        audienceDisplay: {
          projectorView: "sync",
          attendeeDefaultView: "both",
          speakerDefaultView: "lang-b",
        },
      }),
    );

    const relayedConfig = JSON.parse(viewerWs?.sent.at(-1) ?? "{}") as {
      type: string;
      bidirectional: Record<string, unknown>;
    };
    expect(relayedConfig.type).toBe("translation-config");
    expect("inputToA" in relayedConfig.bidirectional).toBe(false);
    expect("inputToB" in relayedConfig.bidirectional).toBe(false);
    expect("inputRouting" in relayedConfig.bidirectional).toBe(false);
  });

  it("streams 200 long entries over 64KB via subtitle-upsert to live and late viewers and reports oversized frames", async () => {
    const { ctx, sockets } = createHibernationHarness();
    const env = {} as Env;
    const publisherToken = "pub-secret-200";
    const publisherTokenHash = await sha256Hex(publisherToken);
    const room = new SubtitleRoom(ctx, env);

    await room.fetch(
      new Request("https://room.internal/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publisherTokenHash, snapshot: INITIAL_SNAPSHOT }),
      }),
    );

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=viewer", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const liveViewer = sockets[0]?.ws;

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=publisher", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const pubWs = sockets[1]?.ws as unknown as WebSocket;
    const pubMock = sockets[1]?.ws;
    await room.webSocketMessage(pubWs, JSON.stringify({ type: "auth", publisherToken }));

    for (let i = 1; i <= 200; i += 1) {
      await room.webSocketMessage(
        pubWs,
        JSON.stringify({
          type: "subtitle-upsert",
          entry: {
            id: `sub-${i}`,
            timestamp: 1000 + i,
            sourceText: `Sentence number ${i}: ${"Long English lecture transcript text ".repeat(5)}`,
            translatedText: `発話番号 ${i}: ${"長い日本語のリアルタイム翻訳字幕テキスト ".repeat(5)}`,
            targetLanguageCode: "ja",
            isFinal: true,
          },
        }),
      );
    }

    const upsertFrames = (liveViewer?.sent ?? [])
      .map((raw) => JSON.parse(raw) as { type: string; entry?: { id: string } })
      .filter((msg) => msg.type === "subtitle-upsert");
    expect(upsertFrames).toHaveLength(200);
    expect(upsertFrames.at(-1)?.entry?.id).toBe("sub-200");

    await room.fetch(
      new Request("https://room.internal/ws/rooms/r1?role=viewer", {
        headers: { Upgrade: "websocket" },
      }),
    );
    const lateViewer = sockets[2]?.ws;
    const encoder = new TextEncoder();
    for (const rawFrame of lateViewer?.sent ?? []) {
      expect(encoder.encode(rawFrame).byteLength).toBeLessThanOrEqual(64 * 1024);
    }
    const lateUpserts = (lateViewer?.sent ?? [])
      .map((raw) => JSON.parse(raw) as { type: string; entry?: { id: string } })
      .filter((msg) => msg.type === "subtitle-upsert");
    expect(lateUpserts).toHaveLength(200);
    expect(lateUpserts[0]?.entry?.id).toBe("sub-1");
    expect(lateUpserts[199]?.entry?.id).toBe("sub-200");

    const hugePayload = JSON.stringify({
      type: "subtitle-upsert",
      entry: {
        id: "huge",
        timestamp: 9999,
        sourceText: "X".repeat(70 * 1024),
        translatedText: "Y",
        targetLanguageCode: "ja",
        isFinal: true,
      },
    });
    await room.webSocketMessage(pubWs, hugePayload);
    expect(JSON.parse(pubMock?.sent.at(-1) ?? "{}")).toEqual({
      type: "error",
      code: "payload-too-large",
      maxBytes: 64 * 1024,
    });
  });
});
