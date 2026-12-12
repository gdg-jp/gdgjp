import { describe, expect, it, vi } from "vitest";
import type { SessionAuthProvider } from "./auth-provider";
import {
  GeminiLiveClient,
  type GeminiLiveClientTiming,
  type SocketLike,
  classifyCloseError,
} from "./client";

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

function createHarness(timing: Partial<GeminiLiveClientTiming> = {}) {
  const sockets: FakeWebSocket[] = [];
  const authProvider: SessionAuthProvider = {
    getSessionCredential: vi.fn().mockResolvedValue({
      kind: "ephemeral-token",
      token: "auth_tokens/t3",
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
    { baseBackoffMs: 1, handoverRetryMs: 1, drainMs: 5, keepaliveCheckMs: 60_000, ...timing },
  );
  const statusHistory: Array<{ status: string; detail?: string }> = [];
  const errors: Array<{ message: string; kind: string }> = [];
  const deltas: Array<{ sourceText?: string; translatedText?: string }> = [];
  const start = () =>
    client.start({
      targetLanguageCode: "ja",
      echoTargetLanguage: false,
      callbacks: {
        onStatusChange: (status, detail) => statusHistory.push({ status, detail }),
        onTranscription: (delta) => deltas.push(delta),
        onError: (message, kind) => errors.push({ message, kind }),
      },
    });
  const ready = (socket: FakeWebSocket | undefined) => {
    socket?.open();
    socket?.emit("message", { data: JSON.stringify({ setupComplete: {} }) });
  };
  return { sockets, client, statusHistory, errors, deltas, start, ready };
}

function sentMessages(socket: FakeWebSocket | undefined): Array<Record<string, unknown>> {
  return (socket?.sent ?? []).map((item) => JSON.parse(item) as Record<string, unknown>);
}

function audioPayloads(socket: FakeWebSocket | undefined): unknown[] {
  return sentMessages(socket)
    .map((item) => (item.realtimeInput as { audio?: { data?: unknown } } | undefined)?.audio?.data)
    .filter((item) => item !== undefined);
}

function hasAudioStreamEnd(socket: FakeWebSocket | undefined): boolean {
  return sentMessages(socket).some(
    (item) => (item.realtimeInput as { audioStreamEnd?: unknown } | undefined)?.audioStreamEnd,
  );
}

describe("GeminiLiveClient session limits", () => {
  it("sends a silent audio chunk when no client message was sent within the idle window", async () => {
    let clock = 0;
    const harness = createHarness({
      keepaliveCheckMs: 2,
      keepaliveIdleMs: 45_000,
      now: () => clock,
    });
    await harness.start();
    harness.ready(harness.sockets[0]);

    clock = 44_000;
    await new Promise((resolve) => globalThis.setTimeout(resolve, 20));
    expect(audioPayloads(harness.sockets[0])).toHaveLength(0);

    clock = 46_000;
    await vi.waitFor(() => expect(audioPayloads(harness.sockets[0])).toHaveLength(1));
    const silence = audioPayloads(harness.sockets[0])[0] as string;
    expect(atob(silence)).toHaveLength(3200);
    expect([...atob(silence)].every((char) => char === "\u0000")).toBe(true);

    clock = 60_000;
    harness.client.sendAudioChunk("SPEECH");
    await new Promise((resolve) => globalThis.setTimeout(resolve, 20));
    expect(audioPayloads(harness.sockets[0])).toEqual([silence, "SPEECH"]);
    harness.client.stop();
  });

  it("reconnects instead of failing when the server closes an idle session with 1008", async () => {
    const harness = createHarness();
    await harness.start();
    harness.ready(harness.sockets[0]);

    harness.sockets[0]?.emit("close", {
      code: 1008,
      reason: "Session closed due to client inactivity.",
    });
    await vi.waitFor(() => expect(harness.sockets).toHaveLength(2));
    harness.ready(harness.sockets[1]);

    expect(harness.errors).toHaveLength(0);
    expect(harness.statusHistory.at(-1)?.status).toBe("connected");
    harness.client.stop();
  });

  it("keeps auth failures fatal", () => {
    expect(classifyCloseError(1008, "API key not valid").retryable).toBe(false);
    expect(classifyCloseError(1008, "Session closed due to client inactivity.").retryable).toBe(
      true,
    );
    expect(classifyCloseError(1008, "").retryable).toBe(true);
  });

  it("opens a fresh session on goAway and switches audio only after it is ready", async () => {
    const harness = createHarness();
    await harness.start();
    harness.ready(harness.sockets[0]);
    harness.sockets[0]?.emit("message", {
      data: JSON.stringify({ sessionResumptionUpdate: { newHandle: "h-old", resumable: true } }),
    });
    const statusCountBeforeHandover = harness.statusHistory.length;

    harness.sockets[0]?.emit("message", { data: JSON.stringify({ goAway: { timeLeft: "50s" } }) });
    await vi.waitFor(() => expect(harness.sockets).toHaveLength(2));

    harness.client.sendAudioChunk("BEFORE_SWITCH");
    expect(audioPayloads(harness.sockets[0])).toEqual(["BEFORE_SWITCH"]);

    harness.sockets[1]?.open();
    const setup = sentMessages(harness.sockets[1])[0]?.setup as { sessionResumption?: unknown };
    expect(setup.sessionResumption).toEqual({});
    harness.sockets[1]?.emit("message", { data: JSON.stringify({ setupComplete: {} }) });

    harness.client.sendAudioChunk("AFTER_SWITCH");
    expect(audioPayloads(harness.sockets[1])).toEqual(["AFTER_SWITCH"]);
    expect(audioPayloads(harness.sockets[0])).toEqual(["BEFORE_SWITCH"]);
    expect(hasAudioStreamEnd(harness.sockets[0])).toBe(true);

    harness.sockets[0]?.emit("message", {
      data: JSON.stringify({ serverContent: { outputTranscription: { text: "残りの訳" } } }),
    });
    expect(harness.deltas.at(-1)?.translatedText).toBe("残りの訳");

    await vi.waitFor(() => expect(harness.sockets[0]?.readyState).toBe(3));
    expect(harness.sockets).toHaveLength(2);
    expect(harness.errors).toHaveLength(0);
    expect(
      harness.statusHistory
        .slice(statusCountBeforeHandover)
        .every((item) => item.status === "connected"),
    ).toBe(true);
    harness.client.stop();
  });

  it("promotes the pending session when the old one is closed before the handover completes", async () => {
    const harness = createHarness();
    await harness.start();
    harness.ready(harness.sockets[0]);

    harness.sockets[0]?.emit("message", { data: JSON.stringify({ goAway: { timeLeft: "50s" } }) });
    await vi.waitFor(() => expect(harness.sockets).toHaveLength(2));
    harness.sockets[0]?.emit("close", { code: 1008, reason: "GoAway drain deadline exceeded" });
    expect(harness.sockets).toHaveLength(2);

    harness.ready(harness.sockets[1]);
    harness.client.sendAudioChunk("ON_NEW_SESSION");
    expect(audioPayloads(harness.sockets[1])).toEqual(["ON_NEW_SESSION"]);
    expect(harness.errors).toHaveLength(0);
    expect(harness.statusHistory.at(-1)?.status).toBe("connected");
    harness.client.stop();
  });

  it("drops a resumption handle the server refused and starts a fresh session", async () => {
    const harness = createHarness();
    await harness.start();
    harness.ready(harness.sockets[0]);
    harness.sockets[0]?.emit("message", {
      data: JSON.stringify({ sessionResumptionUpdate: { newHandle: "h1", resumable: true } }),
    });

    harness.sockets[0]?.emit("close", { code: 1006, reason: "network drop" });
    await vi.waitFor(() => expect(harness.sockets).toHaveLength(2));
    harness.sockets[1]?.open();
    const resumedSetup = sentMessages(harness.sockets[1])[0]?.setup as {
      sessionResumption?: unknown;
    };
    expect(resumedSetup.sessionResumption).toEqual({ handle: "h1" });

    harness.sockets[1]?.emit("close", { code: 1011, reason: "invalid handle" });
    await vi.waitFor(() => expect(harness.sockets).toHaveLength(3));
    harness.sockets[2]?.open();
    const freshSetup = sentMessages(harness.sockets[2])[0]?.setup as {
      sessionResumption?: unknown;
    };
    expect(freshSetup.sessionResumption).toEqual({});
    harness.client.stop();
  });
});
