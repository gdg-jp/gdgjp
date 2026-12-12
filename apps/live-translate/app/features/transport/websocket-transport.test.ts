import { describe, expect, it, vi } from "vitest";
import type { SubtitleSyncState } from "./transport";
import {
  WebSocketRoomPublisher,
  WebSocketRoomViewer,
  buildRoomWebSocketUrl,
} from "./websocket-transport";

interface SocketHandlerMap {
  open: Array<(event?: unknown) => void>;
  message: Array<(event: { data: unknown }) => void>;
  close: Array<(event: { code?: number; reason?: string }) => void>;
  error: Array<(event?: unknown) => void>;
}

function createFakeSocket() {
  const listeners: SocketHandlerMap = {
    open: [],
    message: [],
    close: [],
    error: [],
  };
  const sent: string[] = [];
  const closedWith: Array<{ code?: number; reason?: string }> = [];

  const socket = {
    readyState: 1,
    send(data: string) {
      sent.push(data);
    },
    close(code?: number, reason?: string) {
      socket.readyState = 3;
      closedWith.push({ code, reason });
    },
    addEventListener(type: string, listener: (event: unknown) => void) {
      if (type in listeners) {
        listeners[type as keyof SocketHandlerMap].push(listener as never);
      }
    },
    removeEventListener(type: string, listener: (event: unknown) => void) {
      if (type in listeners) {
        listeners[type as keyof SocketHandlerMap] = listeners[
          type as keyof SocketHandlerMap
        ].filter((item) => item !== listener) as never;
      }
    },
  };

  return {
    socket,
    sent,
    closedWith,
    triggerOpen() {
      for (const listener of listeners.open) {
        listener({});
      }
    },
    triggerMessage(payload: unknown) {
      const data = typeof payload === "string" ? payload : JSON.stringify(payload);
      for (const listener of listeners.message) {
        listener({ data });
      }
    },
    triggerClose(code = 1000, reason = "") {
      socket.readyState = 3;
      for (const listener of listeners.close) {
        listener({ code, reason });
      }
    },
  };
}

const SAMPLE_SNAPSHOT: SubtitleSyncState = {
  entries: [
    {
      id: "sub-1",
      timestamp: 100,
      sourceText: "Hello",
      translatedText: "こんにちは",
      targetLanguageCode: "ja",
      isFinal: true,
    },
  ],
  settings: {
    filterMode: "both",
    layoutMode: "stacked",
    fontSizePx: 32,
    autoScroll: true,
  },
  targetLanguageCode: "ja",
  isRunning: true,
};

describe("websocket room transport", () => {
  it("builds ws/wss URLs with role parameter", () => {
    expect(buildRoomWebSocketUrl("https://translate.gdgs.jp", "room-abc", "viewer")).toBe(
      "wss://translate.gdgs.jp/ws/rooms/room-abc?role=viewer",
    );
    expect(buildRoomWebSocketUrl("http://localhost:5173", "room abc", "publisher")).toBe(
      "ws://localhost:5173/ws/rooms/room%20abc?role=publisher",
    );
  });

  it("authenticates publisher, buffers publish until auth-ok, and tracks viewer count", () => {
    const fake = createFakeSocket();
    const statuses: string[] = [];
    const counts: number[] = [];

    const publisher = new WebSocketRoomPublisher(
      "wss://translate.gdgs.jp/ws/rooms/room-1?role=publisher",
      "secret-token",
      {
        onStatusChange: (status) => statuses.push(status),
        onViewerCountChange: (count) => counts.push(count),
      },
      () => fake.socket,
      10,
    );

    publisher.start(SAMPLE_SNAPSHOT);
    expect(statuses).toEqual(["connecting"]);

    publisher.publish({ type: "clear" });
    expect(fake.sent).toHaveLength(0);

    fake.triggerOpen();
    expect(JSON.parse(fake.sent[0] ?? "{}")).toEqual({
      type: "auth",
      publisherToken: "secret-token",
    });

    fake.triggerMessage({ type: "auth-ok", viewerCount: 3 });
    expect(statuses).toEqual(["connecting", "connected"]);
    expect(counts).toEqual([3]);
    expect(JSON.parse(fake.sent[1] ?? "{}")).toEqual({
      type: "state-snapshot",
      state: SAMPLE_SNAPSHOT,
    });

    publisher.publish({ type: "clear" });
    expect(JSON.parse(fake.sent[2] ?? "{}")).toEqual({ type: "clear" });

    fake.triggerMessage({ type: "viewer-count", count: 7 });
    expect(counts).toEqual([3, 7]);

    fake.triggerMessage({ type: "room-closed" });
    expect(statuses.at(-1)).toBe("closed");
    expect(fake.closedWith.at(-1)).toEqual({ code: 1000, reason: "room-closed" });

    publisher.close();
  });

  it("notifies publisher onError when server reports payload-too-large", () => {
    const fake = createFakeSocket();
    const errors: Array<{ code: string; maxBytes?: number }> = [];
    const publisher = new WebSocketRoomPublisher(
      "wss://translate.gdgs.jp/ws/rooms/room-1?role=publisher",
      "secret-token",
      {
        onError: (code, maxBytes) => errors.push({ code, maxBytes }),
      },
      () => fake.socket,
      10,
    );

    publisher.start();
    fake.triggerOpen();
    fake.triggerMessage({ type: "auth-ok", viewerCount: 0 });
    fake.triggerMessage({ type: "error", code: "payload-too-large", maxBytes: 65536 });
    expect(errors).toEqual([{ code: "payload-too-large", maxBytes: 65536 }]);
    publisher.close();
  });

  it("stops reconnecting when publisher auth is rejected with 4001", () => {
    const fake = createFakeSocket();
    const statuses: string[] = [];
    const publisher = new WebSocketRoomPublisher(
      "wss://translate.gdgs.jp/ws/rooms/room-1?role=publisher",
      "bad-token",
      { onStatusChange: (status) => statuses.push(status) },
      () => fake.socket,
      10,
    );

    publisher.start();
    fake.triggerOpen();
    fake.triggerClose(4001, "unauthorized");
    expect(statuses).toEqual(["connecting", "error"]);
  });

  it("receives transport messages, closes socket on room-closed, and stops reconnecting", () => {
    const fake = createFakeSocket();
    const statuses: string[] = [];
    const received: unknown[] = [];
    const onRoomClosed = vi.fn();

    const viewer = new WebSocketRoomViewer(
      "wss://translate.gdgs.jp/ws/rooms/room-1?role=viewer",
      {
        onStatusChange: (status) => statuses.push(status),
        onMessage: (message) => received.push(message),
        onRoomClosed,
      },
      () => fake.socket,
      10,
    );

    viewer.start();
    fake.triggerOpen();
    expect(statuses).toEqual(["connecting", "connected"]);

    fake.triggerMessage({ type: "state-snapshot", state: SAMPLE_SNAPSHOT });
    expect(received).toEqual([{ type: "state-snapshot", state: SAMPLE_SNAPSHOT }]);

    fake.triggerMessage({ type: "room-closed" });
    expect(onRoomClosed).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toBe("closed");
    expect(fake.closedWith.at(-1)).toEqual({ code: 1000, reason: "room-closed" });

    viewer.close();
  });
});
