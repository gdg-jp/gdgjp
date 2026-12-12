import { describe, expect, it, vi } from "vitest";
import {
  type SubtitleState,
  resolveBidirectionalTexts,
  subtitleReducer,
} from "~/features/subtitles/state";
import type { TranslationClient, TranslationClientStartOptions } from "./client";
import {
  type ActiveTranslationDirection,
  type DualDirectionTranscriptionEvent,
  DualDirectionTranslationManager,
} from "./dual-session";

function createFakeClient() {
  let currentOptions: TranslationClientStartOptions | null = null;
  const client: TranslationClient & {
    triggerStatus: (
      status: "idle" | "connecting" | "connected" | "reconnecting" | "paused" | "error",
      detail?: string,
    ) => void;
    triggerTranscription: (delta: {
      sourceText?: string;
      interimSourceText?: string;
      translatedText?: string;
      isFinal: boolean;
    }) => void;
    triggerError: (message: string, kind?: "auth" | "rate-limit" | "network") => void;
  } = {
    start: vi.fn(async (options) => {
      currentOptions = options;
      options.callbacks.onStatusChange("connected");
    }),
    sendAudioChunk: vi.fn(),
    sendAudioStreamEnd: vi.fn(),
    stop: vi.fn(),
    triggerStatus(status, detail) {
      currentOptions?.callbacks.onStatusChange(status, detail);
    },
    triggerTranscription(delta) {
      currentOptions?.callbacks.onTranscription(delta);
    },
    triggerError(message, kind = "network") {
      currentOptions?.callbacks.onError(message, kind);
    },
  };
  return client;
}

describe("DualDirectionTranslationManager", () => {
  it("starts both direction sessions with echoTargetLanguage=false and pauses opposite side when active translation arrives", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);
    const events: DualDirectionTranscriptionEvent[] = [];
    const directions: ActiveTranslationDirection[] = [];

    await manager.start({
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: true,
      callbacks: {
        onStatusChange: vi.fn(),
        onTranscription: (event) => events.push(event),
        onActiveDirectionChange: (direction) => directions.push(direction),
        onError: vi.fn(),
      },
    });

    expect(clientToA.start).toHaveBeenCalledWith(
      expect.objectContaining({ targetLanguageCode: "ja", echoTargetLanguage: false }),
    );
    expect(clientToB.start).toHaveBeenCalledWith(
      expect.objectContaining({ targetLanguageCode: "en", echoTargetLanguage: false }),
    );

    manager.sendAudioChunk("c1");
    expect(clientToA.sendAudioChunk).toHaveBeenCalledWith("c1");
    expect(clientToB.sendAudioChunk).toHaveBeenCalledWith("c1");

    clientToA.triggerTranscription({
      sourceText: "Hello everyone",
      translatedText: "皆さんこんにちは",
      isFinal: false,
    });
    expect(directions).toEqual(["toA"]);
    expect(clientToB.sendAudioStreamEnd).toHaveBeenCalledTimes(1);
    expect(events[0]).toMatchObject({
      sourceLanguageCode: "en",
      targetLanguageCode: "ja",
    });

    manager.sendAudioChunk("c2");
    expect(clientToA.sendAudioChunk).toHaveBeenCalledTimes(2);
    expect(clientToB.sendAudioChunk).toHaveBeenCalledTimes(1);

    manager.onSilence(["pre-1", "pre-2"]);
    expect(manager.getActiveDirection()).toBe("both");
    expect(clientToB.sendAudioChunk).toHaveBeenCalledWith("pre-1");
    expect(clientToB.sendAudioChunk).toHaveBeenCalledWith("pre-2");

    manager.sendAudioChunk("c3");
    expect(clientToB.sendAudioChunk).toHaveBeenCalledWith("c3");
  });

  it("re-arms both directions on turnComplete or mid-turn source without translation", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);

    await manager.start({
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: true,
      callbacks: {
        onStatusChange: vi.fn(),
        onTranscription: vi.fn(),
        onActiveDirectionChange: vi.fn(),
        onError: vi.fn(),
      },
    });

    clientToA.triggerTranscription({
      sourceText: "Good morning",
      translatedText: "おはようございます",
      isFinal: true,
    });
    expect(manager.getActiveDirection()).toBe("both");

    clientToB.triggerTranscription({
      sourceText: "質問があります",
      translatedText: "I have a question",
      isFinal: false,
    });
    expect(manager.getActiveDirection()).toBe("toB");

    clientToB.triggerTranscription({
      sourceText: "",
      translatedText: "",
      isFinal: true,
    });
    expect(manager.getActiveDirection()).toBe("both");

    clientToA.triggerTranscription({
      sourceText: "Thank you",
      translatedText: "ありがとうございます",
      isFinal: false,
    });
    expect(manager.getActiveDirection()).toBe("toA");

    clientToA.triggerTranscription({
      interimSourceText: "次のご質問をお受けします",
      isFinal: true,
    });
    expect(manager.getActiveDirection()).toBe("both");
  });

  it("stays connected if only one side errors and reports error only when both fail", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);
    const onStatusChange = vi.fn();
    const onError = vi.fn();

    await manager.start({
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: true,
      callbacks: {
        onStatusChange,
        onTranscription: vi.fn(),
        onActiveDirectionChange: vi.fn(),
        onError,
      },
    });

    clientToB.triggerError("network failure");
    expect(onError).not.toHaveBeenCalled();
    expect(onStatusChange).toHaveBeenLastCalledWith("connected");

    clientToA.triggerError("network failure");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onStatusChange).toHaveBeenLastCalledWith("error", "network failure");
  });

  it("isolates split audio streams via sendAudioChunkTo and sendAudioStreamEndTo", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);

    await manager.start({
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: false,
      callbacks: {
        onStatusChange: vi.fn(),
        onTranscription: vi.fn(),
        onActiveDirectionChange: vi.fn(),
        onError: vi.fn(),
      },
    });

    manager.sendAudioChunkTo("toA", "pcm-a");
    expect(clientToA.sendAudioChunk).toHaveBeenCalledWith("pcm-a");
    expect(clientToB.sendAudioChunk).not.toHaveBeenCalled();

    manager.sendAudioChunkTo("toB", "pcm-b");
    expect(clientToB.sendAudioChunk).toHaveBeenCalledWith("pcm-b");

    manager.sendAudioStreamEndTo("toA");
    expect(clientToA.sendAudioStreamEnd).toHaveBeenCalledTimes(1);
    expect(clientToB.sendAudioStreamEnd).not.toHaveBeenCalled();

    manager.sendAudioStreamEndTo("toB");
    expect(clientToB.sendAudioStreamEnd).toHaveBeenCalledTimes(1);
  });

  it("shows one utterance once, with its source in the speaker's language pane", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);
    let state: SubtitleState = { entries: [], activeId: null, sequence: 0 };

    await manager.start({
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: true,
      callbacks: {
        onStatusChange: vi.fn(),
        onTranscription: (event) => {
          state = subtitleReducer(state, {
            type: "delta",
            delta: event.delta,
            sourceLanguageCode: event.sourceLanguageCode,
            targetLanguageCode: event.targetLanguageCode,
          });
        },
        onActiveDirectionChange: vi.fn(),
        onError: vi.fn(),
      },
    });

    clientToB.triggerTranscription({ sourceText: "Hello every", isFinal: false });
    clientToA.triggerTranscription({ sourceText: "Hello every", isFinal: false });
    clientToB.triggerTranscription({ sourceText: "one, welcome.", isFinal: false });
    clientToA.triggerTranscription({ sourceText: "one, welcome.", isFinal: false });
    expect(state.entries).toHaveLength(0);

    clientToA.triggerTranscription({
      translatedText: "皆さんこんにちは、ようこそ。",
      isFinal: false,
    });
    clientToA.triggerTranscription({ isFinal: true });
    clientToB.triggerTranscription({ isFinal: true });

    expect(state.entries).toHaveLength(1);
    expect(resolveBidirectionalTexts(state.entries[0], "ja", "en")).toEqual({
      textA: "皆さんこんにちは、ようこそ。",
      textB: "Hello everyone, welcome.",
    });
    expect(state.entries[0]).toMatchObject({ sourceLanguageCode: "en", isFinal: true });

    clientToA.triggerTranscription({ sourceText: "質問があります", isFinal: false });
    clientToB.triggerTranscription({ sourceText: "質問があります", isFinal: false });
    clientToB.triggerTranscription({ translatedText: "I have a question.", isFinal: true });

    expect(state.entries).toHaveLength(2);
    expect(resolveBidirectionalTexts(state.entries[1], "ja", "en")).toEqual({
      textA: "質問があります",
      textB: "I have a question.",
    });
  });
});
