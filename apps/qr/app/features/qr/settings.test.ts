import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  type SettingsStorage,
  createSettingsStore,
  parseSettings,
} from "./settings";

function memoryStorage(initial: string | null, writable: boolean) {
  let stored = initial;
  const storage: SettingsStorage = {
    getItem: (key) => (key === SETTINGS_STORAGE_KEY ? stored : null),
    setItem: (_key, value) => {
      if (!writable) throw new Error("QuotaExceededError");
      stored = value;
    },
    removeItem: () => {
      if (!writable) throw new Error("QuotaExceededError");
      stored = null;
    },
  };
  return { storage, read: () => stored };
}

describe("settings persistence parser", () => {
  it("falls back to defaults on null or invalid JSON", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{broken")).toEqual(DEFAULT_SETTINGS);
  });

  it("opens on the URL tab unless Wi-Fi was chosen", () => {
    expect(DEFAULT_SETTINGS.activeTab).toBe("text");
    expect(parseSettings(JSON.stringify({ activeTab: "wifi" })).activeTab).toBe("wifi");
    expect(parseSettings(JSON.stringify({ activeTab: "other" })).activeTab).toBe("text");
  });

  it("sanitizes invalid fields while keeping valid persisted preferences", () => {
    const parsed = parseSettings(
      JSON.stringify({
        activeTab: "wifi",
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
      activeTab: "wifi",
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

describe("settings store", () => {
  it("persists changes and notifies subscribers", () => {
    const memory = memoryStorage(null, true);
    const store = createSettingsStore(() => memory.storage);
    const listener = vi.fn();
    store.subscribe(listener);

    store.update({ activeTab: "wifi", ecLevel: "Q" });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toMatchObject({ activeTab: "wifi", ecLevel: "Q" });
    expect(parseSettings(memory.read())).toMatchObject({ activeTab: "wifi", ecLevel: "Q" });
  });

  it("keeps and announces changes in memory when storage refuses the write", () => {
    const memory = memoryStorage(JSON.stringify({ activeTab: "wifi", ecLevel: "H" }), false);
    const store = createSettingsStore(() => memory.storage);
    const listener = vi.fn();
    store.subscribe(listener);
    expect(store.getSnapshot()).toMatchObject({ activeTab: "wifi", ecLevel: "H" });

    store.update({ activeTab: "text", ecLevel: "L" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toMatchObject({ activeTab: "text", ecLevel: "L" });

    store.reset();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot()).toEqual(DEFAULT_SETTINGS);
  });

  it("works with defaults when storage cannot be opened at all", () => {
    const store = createSettingsStore(() => {
      throw new Error("SecurityError");
    });
    expect(store.getSnapshot()).toEqual(DEFAULT_SETTINGS);
    store.update({ activeTab: "wifi" });
    expect(store.getSnapshot().activeTab).toBe("wifi");
  });
});
