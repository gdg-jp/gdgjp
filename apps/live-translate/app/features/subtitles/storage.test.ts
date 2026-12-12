import { describe, expect, it } from "vitest";
import {
  clampFontSizePx,
  loadAudienceDisplaySettings,
  loadBidirectionalSettings,
  loadContextPreset,
  loadDisplaySettings,
  loadTargetLanguage,
  loadVadSettings,
  saveAudienceDisplaySettings,
  saveBidirectionalSettings,
  saveContextPreset,
  saveDisplaySettings,
  saveTargetLanguage,
  saveVadSettings,
} from "./storage";
import {
  DEFAULT_AUDIENCE_DISPLAY_SETTINGS,
  DEFAULT_BIDIRECTIONAL_SETTINGS,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_VAD_SETTINGS,
  EMPTY_CONTEXT_PRESET,
  MAX_FONT_SIZE_PX,
  MAX_VAD_THRESHOLD,
  MIN_FONT_SIZE_PX,
  MIN_VAD_THRESHOLD,
} from "./types";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("subtitle display settings storage", () => {
  it("clamps font sizes to 16px..72px", () => {
    expect(clampFontSizePx(8)).toBe(MIN_FONT_SIZE_PX);
    expect(clampFontSizePx(16)).toBe(16);
    expect(clampFontSizePx(48)).toBe(48);
    expect(clampFontSizePx(99)).toBe(MAX_FONT_SIZE_PX);
  });

  it("T-08: persists and restores display settings and target language from localStorage", () => {
    const storage = createMemoryStorage();
    expect(loadDisplaySettings(storage)).toEqual(DEFAULT_DISPLAY_SETTINGS);

    saveDisplaySettings(
      {
        filterMode: "ja-only",
        layoutMode: "two-column",
        fontSizePx: 72,
        autoScroll: false,
      },
      storage,
    );
    saveTargetLanguage("en", storage);

    expect(loadDisplaySettings(storage)).toEqual({
      filterMode: "ja-only",
      layoutMode: "two-column",
      fontSizePx: 72,
      autoScroll: false,
    });
    expect(loadTargetLanguage(storage)).toBe("en");
  });

  it("persists and restores context presets and falls back safely on invalid JSON", () => {
    const storage = createMemoryStorage();
    expect(loadContextPreset(storage)).toEqual(EMPTY_CONTEXT_PRESET);

    saveContextPreset(
      {
        talkTitle: "Cloudflare Workers Keynote",
        topicSummary: "Low-latency edge architectures",
        glossaryText: "Durable Objects = 状態付きエッジ実行環境",
      },
      storage,
    );
    expect(loadContextPreset(storage)).toEqual({
      talkTitle: "Cloudflare Workers Keynote",
      topicSummary: "Low-latency edge architectures",
      glossaryText: "Durable Objects = 状態付きエッジ実行環境",
    });

    storage.setItem("gdg-live-translate:context-preset", "{broken-json");
    expect(loadContextPreset(storage)).toEqual(EMPTY_CONTEXT_PRESET);
  });

  it("persists, clamps, and restores VAD, bidirectional, and audience display settings", () => {
    const storage = createMemoryStorage();
    expect(loadVadSettings(storage)).toEqual(DEFAULT_VAD_SETTINGS);
    expect(loadBidirectionalSettings(storage)).toEqual(DEFAULT_BIDIRECTIONAL_SETTINGS);
    expect(loadAudienceDisplaySettings(storage)).toEqual(DEFAULT_AUDIENCE_DISPLAY_SETTINGS);

    saveVadSettings(
      {
        enabled: true,
        threshold: 0.9,
        silenceHoldMs: 20000,
        preRollChunks: 99,
        autoPauseMinutes: 120,
      },
      storage,
    );
    expect(loadVadSettings(storage)).toEqual({
      enabled: true,
      threshold: MAX_VAD_THRESHOLD,
      silenceHoldMs: 10000,
      preRollChunks: 15,
      autoPauseMinutes: 60,
    });

    saveVadSettings(
      {
        enabled: false,
        threshold: 0,
        silenceHoldMs: 100,
        preRollChunks: -1,
        autoPauseMinutes: -5,
      },
      storage,
    );
    expect(loadVadSettings(storage)).toEqual({
      enabled: false,
      threshold: MIN_VAD_THRESHOLD,
      silenceHoldMs: 500,
      preRollChunks: 0,
      autoPauseMinutes: 0,
    });

    saveBidirectionalSettings(
      {
        mode: "bidirectional",
        languageA: "ja",
        languageB: "ja",
        autoPauseOppositeDirection: false,
        inputRouting: "split",
        inputToA: { source: "tab", deviceId: "" },
        inputToB: { source: "mic", deviceId: "mic-2" },
      },
      storage,
    );
    expect(loadBidirectionalSettings(storage)).toEqual({
      mode: "bidirectional",
      languageA: "ja",
      languageB: "en",
      autoPauseOppositeDirection: false,
      inputRouting: "split",
      inputToA: { source: "tab", deviceId: "" },
      inputToB: { source: "mic", deviceId: "mic-2" },
    });

    saveAudienceDisplaySettings(
      {
        projectorView: "lang-a",
        attendeeDefaultView: "lang-b",
        speakerDefaultView: "both",
      },
      storage,
    );
    expect(loadAudienceDisplaySettings(storage)).toEqual({
      projectorView: "lang-a",
      attendeeDefaultView: "lang-b",
      speakerDefaultView: "both",
    });

    storage.setItem("gdg-live-translate:vad-settings", "not-json");
    storage.setItem("gdg-live-translate:bidirectional-settings", "not-json");
    storage.setItem("gdg-live-translate:audience-display-settings", "not-json");
    expect(loadVadSettings(storage)).toEqual(DEFAULT_VAD_SETTINGS);
    expect(loadBidirectionalSettings(storage)).toEqual(DEFAULT_BIDIRECTIONAL_SETTINGS);
    expect(loadAudienceDisplaySettings(storage)).toEqual(DEFAULT_AUDIENCE_DISPLAY_SETTINGS);
  });
});
