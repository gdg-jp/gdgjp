import { describe, expect, it } from "vitest";
import {
  INITIAL_SUBTITLE_STATE,
  removeCjkSpacing,
  resolveBidirectionalTexts,
  resolveSubtitleView,
  subtitleReducer,
} from "./state";
import { MAX_SUBTITLE_ENTRIES, type SubtitleEntry } from "./types";

describe("subtitle state management", () => {
  it("merges interim/final chunks for an active utterance and finalizes on turn completion", () => {
    let state = subtitleReducer(INITIAL_SUBTITLE_STATE, {
      type: "delta",
      targetLanguageCode: "ja",
      timestamp: 100,
      delta: {
        interimSourceText: "Hello",
        isFinal: false,
      },
    });
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.sourceText).toBe("Hello");
    expect(state.entries[0]?.isFinal).toBe(false);

    state = subtitleReducer(state, {
      type: "delta",
      targetLanguageCode: "ja",
      delta: {
        sourceText: "Hello everyone",
        translatedText: "皆さんこんにちは",
        isFinal: true,
      },
    });
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.translatedText).toBe("皆さんこんにちは");
    expect(state.entries[0]?.isFinal).toBe(true);
    expect(state.activeId).toBeNull();
  });

  it("T-06: bounds retained subtitle history to 200 entries by evicting the oldest", () => {
    let state = INITIAL_SUBTITLE_STATE;
    for (let i = 1; i <= MAX_SUBTITLE_ENTRIES + 15; i += 1) {
      state = subtitleReducer(state, {
        type: "delta",
        targetLanguageCode: "ja",
        timestamp: i,
        delta: {
          sourceText: `Line ${i}`,
          translatedText: `行 ${i}`,
          isFinal: true,
        },
      });
    }
    expect(state.entries).toHaveLength(MAX_SUBTITLE_ENTRIES);
    expect(state.entries[0]?.sourceText).toBe("Line 16");
    expect(state.entries[MAX_SUBTITLE_ENTRIES - 1]?.sourceText).toBe(
      `Line ${MAX_SUBTITLE_ENTRIES + 15}`,
    );
  });

  it("T-05: preserves subtitle visibility accurately across display filter mode switches", () => {
    const entry: SubtitleEntry = {
      id: "sub-1",
      timestamp: 1,
      sourceText: "Welcome to GDG Japan.",
      translatedText: "GDG Japan へようこそ。",
      targetLanguageCode: "ja",
      isFinal: true,
    };

    const both = resolveSubtitleView(entry, "both");
    expect(both).toEqual({
      showSource: true,
      showTarget: true,
      sourceText: "Welcome to GDG Japan.",
      targetText: "GDG Japan へようこそ。",
      usedTargetFallback: false,
    });

    const jaOnly = resolveSubtitleView(entry, "ja-only");
    expect(jaOnly.showSource).toBe(false);
    expect(jaOnly.showTarget).toBe(true);
    expect(jaOnly.targetText).toBe("GDG Japan へようこそ。");

    const enOnly = resolveSubtitleView(entry, "en-only");
    expect(enOnly.showSource).toBe(true);
    expect(enOnly.showTarget).toBe(false);
    expect(enOnly.sourceText).toBe("Welcome to GDG Japan.");
  });

  it("T-07: falls back to source text in target-only modes when echoTargetLanguage is false", () => {
    const entry: SubtitleEntry = {
      id: "sub-2",
      timestamp: 2,
      sourceText: "日本語で話している発話です。",
      translatedText: "",
      targetLanguageCode: "ja",
      isFinal: true,
    };

    const jaOnly = resolveSubtitleView(entry, "ja-only");
    expect(jaOnly).toEqual({
      showSource: false,
      showTarget: true,
      sourceText: "",
      targetText: "日本語で話している発話です。",
      usedTargetFallback: true,
    });

    const targetOnly = resolveSubtitleView(entry, "target-only");
    expect(targetOnly).toEqual({
      showSource: false,
      showTarget: true,
      sourceText: "",
      targetText: "日本語で話している発話です。",
      usedTargetFallback: true,
    });
  });

  it("auto-segments continuous speech without turnComplete at sentence boundaries", () => {
    let state = subtitleReducer(INITIAL_SUBTITLE_STATE, {
      type: "delta",
      targetLanguageCode: "ja",
      timestamp: 100,
      delta: {
        sourceText:
          "Welcome everyone to GDG Japan DevFest today, where we will explore live translation.",
        translatedText: "皆さん本日のGDG Japan DevFestへようこそ、ライブ翻訳を探求します。",
        isFinal: false,
      },
    });
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.isFinal).toBe(false);
    expect(state.activeId).toBe("sub-1");

    state = subtitleReducer(state, {
      type: "delta",
      targetLanguageCode: "ja",
      timestamp: 200,
      delta: {
        sourceText: " Let us begin with our first technical demonstration now.",
        translatedText: "最初の技術デモから始めましょう。",
        isFinal: false,
      },
    });
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.isFinal).toBe(true);
    expect(state.activeId).toBeNull();

    state = subtitleReducer(state, {
      type: "delta",
      targetLanguageCode: "ja",
      timestamp: 300,
      delta: {
        sourceText: "This second sentence starts a fresh subtitle segment automatically.",
        translatedText: "この2文目は自動的に新しい字幕セグメントを開始します。",
        isFinal: false,
      },
    });
    expect(state.entries).toHaveLength(2);
    expect(state.entries[1]?.id).toBe("sub-2");
    expect(state.entries[1]?.sourceText).toContain("second sentence");
  });

  it("finalizes active entry automatically when targetLanguageCode flips in bidirectional mode", () => {
    let state = subtitleReducer(INITIAL_SUBTITLE_STATE, {
      type: "delta",
      sourceLanguageCode: "en",
      targetLanguageCode: "ja",
      timestamp: 100,
      delta: {
        sourceText: "Good morning",
        translatedText: "おはようございます",
        isFinal: false,
      },
    });
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.isFinal).toBe(false);

    state = subtitleReducer(state, {
      type: "delta",
      sourceLanguageCode: "ja",
      targetLanguageCode: "en",
      timestamp: 200,
      delta: {
        sourceText: "質問があります",
        translatedText: "I have a question",
        isFinal: false,
      },
    });
    expect(state.entries).toHaveLength(2);
    expect(state.entries[0]?.isFinal).toBe(true);
    expect(state.entries[1]?.targetLanguageCode).toBe("en");
    expect(state.entries[1]?.sourceLanguageCode).toBe("ja");
  });

  it("maps bidirectional entries to lang-a and lang-b views consistently", () => {
    const enToJa: SubtitleEntry = {
      id: "sub-a",
      timestamp: 1,
      sourceText: "Hello",
      translatedText: "こんにちは",
      sourceLanguageCode: "en",
      targetLanguageCode: "ja",
      isFinal: true,
    };
    expect(resolveBidirectionalTexts(enToJa, "ja", "en")).toEqual({
      textA: "こんにちは",
      textB: "Hello",
    });

    const jaToEn: SubtitleEntry = {
      id: "sub-b",
      timestamp: 2,
      sourceText: "ありがとう",
      translatedText: "Thank you",
      sourceLanguageCode: "ja",
      targetLanguageCode: "en",
      isFinal: true,
    };
    expect(resolveBidirectionalTexts(jaToEn, "ja", "en")).toEqual({
      textA: "ありがとう",
      textB: "Thank you",
    });

    expect(
      resolveSubtitleView(enToJa, "lang-a-only", { languageA: "ja", languageB: "en" }),
    ).toEqual({
      showSource: false,
      showTarget: true,
      sourceText: "",
      targetText: "こんにちは",
      usedTargetFallback: false,
    });
    expect(
      resolveSubtitleView(jaToEn, "lang-b-only", { languageA: "ja", languageB: "en" }),
    ).toEqual({
      showSource: false,
      showTarget: true,
      sourceText: "",
      targetText: "Thank you",
      usedTargetFallback: false,
    });
  });
});

describe("removeCjkSpacing", () => {
  it("drops spaces the transcription inserts between Japanese tokens", () => {
    expect(removeCjkSpacing("皆 さんこんにちは。 今日 は GDG の イベント に よう こそ 。")).toBe(
      "皆さんこんにちは。今日は GDG のイベントにようこそ。",
    );
  });

  it("keeps spaces in Latin text and Korean", () => {
    expect(removeCjkSpacing("Thank you for coming.")).toBe("Thank you for coming.");
    expect(removeCjkSpacing("안녕하세요 여러분")).toBe("안녕하세요 여러분");
  });
});
