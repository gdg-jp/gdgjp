import { describe, expect, it, vi } from "vitest";
import type { SessionAuthProvider } from "./auth-provider";
import { GeminiLiveClient, type SocketLike } from "./client";

class FakeWebSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(public readonly url: string) {}

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1000, reason = ""): void {
    this.readyState = 3;
    this.emit("close", { code, reason });
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  open(): void {
    this.readyState = 1;
    this.emit("open", {});
  }
}

describe("GeminiLiveClient", () => {
  it("T-09: retries up to 3 times with backoff on unexpected disconnect and transitions to error", async () => {
    const sockets: FakeWebSocket[] = [];
    const authProvider: SessionAuthProvider = {
      getSessionCredential: vi.fn().mockResolvedValue({
        kind: "ephemeral-token",
        token: "auth_tokens/t1",
        model: "gemini-4-live-translate",
      }),
    };

    const client = new GeminiLiveClient(
      authProvider,
      (url) => {
        const ws = new FakeWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      1,
    );

    const statusHistory: Array<{ status: string; detail?: string }> = [];
    const errors: Array<{ message: string; kind: string }> = [];

    await client.start({
      targetLanguageCode: "ja",
      echoTargetLanguage: false,
      callbacks: {
        onStatusChange: (status, detail) => statusHistory.push({ status, detail }),
        onTranscription: () => undefined,
        onError: (message, kind) => errors.push({ message, kind }),
      },
    });

    expect(sockets).toHaveLength(1);
    sockets[0]?.open();
    sockets[0]?.emit("message", { data: JSON.stringify({ setupComplete: {} }) });

    sockets[0]?.emit("close", { code: 1006, reason: "network drop" });
    await vi.waitFor(() => expect(sockets).toHaveLength(2));

    sockets[1]?.emit("close", { code: 1006, reason: "network drop" });
    await vi.waitFor(() => expect(sockets).toHaveLength(3));

    sockets[2]?.emit("close", { code: 1006, reason: "network drop" });
    await vi.waitFor(() => expect(sockets).toHaveLength(4));

    sockets[3]?.emit("close", { code: 1006, reason: "network drop" });
    await vi.waitFor(() => expect(errors).toHaveLength(1));

    expect(statusHistory.some((item) => item.detail === "再接続中 (1/3)...")).toBe(true);
    expect(statusHistory.some((item) => item.detail === "再接続中 (2/3)...")).toBe(true);
    expect(statusHistory.some((item) => item.detail === "再接続中 (3/3)...")).toBe(true);
    expect(statusHistory[statusHistory.length - 1]?.status).toBe("error");
    expect(errors[0]?.kind).toBe("network");
  });

  it("forwards transcription deltas once setupComplete arrives", async () => {
    const sockets: FakeWebSocket[] = [];
    const authProvider: SessionAuthProvider = {
      getSessionCredential: vi.fn().mockResolvedValue({
        kind: "ephemeral-token",
        token: "auth_tokens/t2",
        model: "gemini-4-live-translate",
      }),
    };
    const client = new GeminiLiveClient(
      authProvider,
      (url) => {
        const ws = new FakeWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      1,
    );

    const deltas: unknown[] = [];
    await client.start({
      targetLanguageCode: "ja",
      echoTargetLanguage: false,
      callbacks: {
        onStatusChange: () => undefined,
        onTranscription: (delta) => deltas.push(delta),
        onError: () => undefined,
      },
    });

    client.sendAudioChunk("IGNORED_BEFORE_SETUP");
    expect(sockets[0]?.sent).toHaveLength(0);

    sockets[0]?.open();
    expect(sockets[0]?.sent).toHaveLength(1);

    sockets[0]?.emit("message", { data: JSON.stringify({ setupComplete: {} }) });
    client.sendAudioChunk("VALID_CHUNK");
    expect(sockets[0]?.sent).toHaveLength(2);

    sockets[0]?.emit("message", {
      data: JSON.stringify({
        serverContent: {
          inputTranscription: { text: "Hello" },
          outputTranscription: { text: "こんにちは" },
          turnComplete: true,
        },
      }),
    });

    expect(deltas).toEqual([
      {
        sourceText: "Hello",
        interimSourceText: undefined,
        translatedText: "こんにちは",
        isFinal: true,
      },
    ]);
    client.stop();
  });
});
