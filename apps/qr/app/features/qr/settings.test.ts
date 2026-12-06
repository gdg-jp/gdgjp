import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "./settings";

describe("settings persistence parser", () => {
  it("falls back to defaults on null or invalid JSON", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{broken")).toEqual(DEFAULT_SETTINGS);
  });

  it("sanitizes invalid fields while keeping valid persisted preferences", () => {
    const parsed = parseSettings(
      JSON.stringify({
        activeTab: "text",
        seedColor: "#2E6C40",
        themeMode: "dark",
        colorVariant: "vibrant",
        ecLevel: "H",
        highContrastQr: true,
        animateQr: false,
        showPasswordOnCard: false,
      }),
    );
    expect(parsed).toEqual({
      activeTab: "text",
      seedColor: "#2E6C40",
      themeMode: "dark",
      colorVariant: "vibrant",
      ecLevel: "H",
      highContrastQr: true,
      animateQr: false,
      showPasswordOnCard: false,
    });

    const sanitized = parseSettings(
      JSON.stringify({
        seedColor: "not-a-color",
        themeMode: "neon",
        ecLevel: "Z",
      }),
    );
    expect(sanitized.seedColor).toBe(DEFAULT_SETTINGS.seedColor);
    expect(sanitized.themeMode).toBe(DEFAULT_SETTINGS.themeMode);
    expect(sanitized.ecLevel).toBe(DEFAULT_SETTINGS.ecLevel);
  });
});
