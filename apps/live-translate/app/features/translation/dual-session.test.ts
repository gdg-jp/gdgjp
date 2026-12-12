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
  it("sends shared audio to both sessions and shows only the session that really translated", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);
    const events: DualDirectionTranscriptionEvent[] = [];
    const directions: ActiveTranslationDirection[] = [];

    await manager.start({
      languageA: "ja",
      languageB: "en",
      routing: "shared",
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

    expect(manager.sendAudioChunk("c1")).toBe(2);
    clientToB.triggerTranscription({
      sourceText: "Hello everyone",
      translatedText: "Hello everyone",
      isFinal: false,
    });
    clientToA.triggerTranscription({
      sourceText: "Hello everyone",
      translatedText: "皆さんこんにちは",
      isFinal: false,
    });
    expect(manager.sendAudioChunk("c2")).toBe(2);
    expect(clientToA.sendAudioChunk).toHaveBeenCalledWith("c2");
    expect(clientToB.sendAudioChunk).toHaveBeenCalledWith("c2");

    expect(directions).toEqual(["toA"]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      delta: { sourceText: "Hello everyone", translatedText: "皆さんこんにちは" },
      sourceLanguageCode: "en",
      targetLanguageCode: "ja",
    });

    clientToA.triggerTranscription({ isFinal: true });
    expect(manager.getActiveDirection()).toBe("both");
  });

  it("drops a phrase echoed back by the session for the language being spoken", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);
    let state: SubtitleState = { entries: [], activeId: null, sequence: 0 };

    await manager.start({
      languageA: "ja",
      languageB: "en",
      routing: "shared",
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

    clientToB.triggerTranscription({ sourceText: "皆さんこんにちは。", isFinal: false });
    clientToA.triggerTranscription({ sourceText: "皆さんこんにちは。", isFinal: false });
    clientToB.triggerTranscription({ translatedText: "Hello everyone.", isFinal: false });

    clientToB.triggerTranscription({ sourceText: " Thank you for coming.", isFinal: false });
    clientToA.triggerTranscription({ sourceText: " Thank you for coming.", isFinal: false });
    clientToB.triggerTranscription({ translatedText: " Thank you for coming.", isFinal: false });
    clientToA.triggerTranscription({
      translatedText: "お越しいただきありがとうございます。",
      isFinal: false,
    });

    clientToA.triggerTranscription({ isFinal: true });
    clientToB.triggerTranscription({ isFinal: true });

    expect(state.entries).toHaveLength(2);
    expect(resolveBidirectionalTexts(state.entries[0], "ja", "en")).toEqual({
      textA: "皆さんこんにちは。",
      textB: "Hello everyone.",
    });
    expect(resolveBidirectionalTexts(state.entries[1], "ja", "en")).toEqual({
      textA: "お越しいただきありがとうございます。",
      textB: "Thank you for coming.",
    });
  });

  it("replays a recorded Q&A exchange into one entry per speaker turn", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);
    let state: SubtitleState = { entries: [], activeId: null, sequence: 0 };

    await manager.start({
      languageA: "ja",
      languageB: "en",
      routing: "shared",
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

    const toA = (delta: { sourceText?: string; translatedText?: string }) =>
      clientToA.triggerTranscription({ ...delta, isFinal: false });
    const toB = (delta: { sourceText?: string; translatedText?: string }) =>
      clientToB.triggerTranscription({ ...delta, isFinal: false });
    const both = (sourceText: string) => {
      toA({ sourceText });
      toB({ sourceText });
    };

    both("Thank you for");
    toA({ translatedText: "お越しいただき" });
    both(" coming. Do you have any");
    toA({ translatedText: "ありがとうございます。" });
    both(" questions?");
    toA({ translatedText: "何か質問はありますか?" });

    both("はい。");
    toB({ translatedText: "Yes." });
    both(" Gemini の");
    both("料金 に つい て");
    toB({ translatedText: " Regarding" });
    both("質問 が あり ます 。");
    toB({ translatedText: " Gemini's pricing," });
    toB({ translatedText: " I have" });
    toB({ translatedText: " a question." });

    both(" Good");
    toA({ translatedText: "いい" });
    both(" question. The");
    toA({ translatedText: "質問ですね。" });
    both(" free tier is enough for this event.");
    toA({ translatedText: "無料プランで、このイベントは十分です。" });

    expect(state.entries.map((entry) => resolveBidirectionalTexts(entry, "ja", "en"))).toEqual([
      {
        textA: "お越しいただきありがとうございます。何か質問はありますか?",
        textB: "Thank you for coming. Do you have any questions?",
      },
      {
        textA: "はい。 Gemini の料金について質問があります。",
        textB: "Yes. Regarding Gemini's pricing, I have a question.",
      },
      {
        textA: "いい質問ですね。無料プランで、このイベントは十分です。",
        textB: "Good question. The free tier is enough for this event.",
      },
    ]);
  });

  it("keeps each pane in its own language when speech runs on without pauses", async () => {
    const clientToA = createFakeClient();
    const clientToB = createFakeClient();
    const manager = new DualDirectionTranslationManager(clientToA, clientToB);
    let state: SubtitleState = { entries: [], activeId: null, sequence: 0 };

    await manager.start({
      languageA: "ja",
      languageB: "en",
      routing: "shared",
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

    const toA = (translatedText: string) =>
      clientToA.triggerTranscription({ translatedText, isFinal: false });
    const toB = (translatedText: string) =>
      clientToB.triggerTranscription({ translatedText, isFinal: false });
    const both = (sourceText: string) => {
      clientToA.triggerTranscription({ sourceText, isFinal: false });
      clientToB.triggerTranscription({ sourceText, isFinal: false });
    };

    both("Thank you for coming. Do");
    toA("お越しいただき");
    both(" you have any questions?");
    toA("ありがとうございます。");
    both("はい 。");
    toA("何か質問");
    both(" Gemini の");
    both("料金 に つい て 質問 が");
    toB(" Yes.");
    toB(" I have a question");
    both("あり ます 。");
    toB(" about Gemini's");
    both(" Good question.");
    toA("いい質問");
    toB(" pricing.");
    both(" The free tier is");
    toA("ですね。");
    toB(" Good question.");
    both(" enough for this");
    toB(" The free");
    toA("無料プラン");
    both(" event.");
    toB(" tier is enough");
    toA("で、このイベント");
    toB(" for this event.");
    toA("には十分です。");

    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
    for (const entry of state.entries) {
      const { textA, textB } = resolveBidirectionalTexts(entry, "ja", "en");
      expect(cjk.test(textB)).toBe(false);
      if (entry.sourceLanguageCode === "ja") {
        expect(textA).not.toMatch(/Good question|Thank you/);
      }
    }
    const english = state.entries
      .filter((entry) => entry.targetLanguageCode === "en")
      .map((entry) => entry.translatedText)
      .join("");
    expect(english.trim()).toBe("Yes. I have a question about Gemini's pricing.");
    const japanese = state.entries
      .filter((entry) => entry.targetLanguageCode === "ja")
      .map((entry) => entry.translatedText)
      .join("");
    expect(japanese).toBe(
      "お越しいただきありがとうございます。何か質問いい質問ですね。無料プランで、このイベントには十分です。",
    );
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
      routing: "shared",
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
      routing: "split",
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
      routing: "shared",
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
