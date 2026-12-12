import { describe, expect, it } from "vitest";
import {
  clampFontSizePx,
  loadContextPreset,
  loadDisplaySettings,
  loadTargetLanguage,
  saveContextPreset,
  saveDisplaySettings,
  saveTargetLanguage,
} from "./storage";
import {
  DEFAULT_DISPLAY_SETTINGS,
  EMPTY_CONTEXT_PRESET,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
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
});
