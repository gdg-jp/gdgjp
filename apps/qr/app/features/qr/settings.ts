import { useCallback, useSyncExternalStore } from "react";
import type { AppSettings } from "./types";

export const SETTINGS_STORAGE_KEY = "gdgjp_qr_settings_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  activeTab: "wifi",
  seedColor: "#1B6EF3",
  themeMode: "system",
  colorVariant: "expressive",
  ecLevel: "M",
  highContrastQr: false,
  animateQr: true,
  showPasswordOnCard: true,
};

export function parseSettings(raw: string | null): AppSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      activeTab: parsed.activeTab === "text" ? "text" : "wifi",
      seedColor:
        typeof parsed.seedColor === "string" && /^#[0-9a-fA-F]{6}$/.test(parsed.seedColor)
          ? parsed.seedColor
          : DEFAULT_SETTINGS.seedColor,
      themeMode:
        parsed.themeMode === "light" || parsed.themeMode === "dark" || parsed.themeMode === "system"
          ? parsed.themeMode
          : DEFAULT_SETTINGS.themeMode,
      colorVariant:
        parsed.colorVariant === "tonalSpot" ||
        parsed.colorVariant === "expressive" ||
        parsed.colorVariant === "vibrant"
          ? parsed.colorVariant
          : DEFAULT_SETTINGS.colorVariant,
      ecLevel:
        parsed.ecLevel === "L" ||
        parsed.ecLevel === "M" ||
        parsed.ecLevel === "Q" ||
        parsed.ecLevel === "H"
          ? parsed.ecLevel
          : DEFAULT_SETTINGS.ecLevel,
      highContrastQr:
        typeof parsed.highContrastQr === "boolean"
          ? parsed.highContrastQr
          : DEFAULT_SETTINGS.highContrastQr,
      animateQr:
        typeof parsed.animateQr === "boolean" ? parsed.animateQr : DEFAULT_SETTINGS.animateQr,
      showPasswordOnCard:
        typeof parsed.showPasswordOnCard === "boolean"
          ? parsed.showPasswordOnCard
          : DEFAULT_SETTINGS.showPasswordOnCard,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedSnapshot: AppSettings = DEFAULT_SETTINGS;

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function getClientSnapshot(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw === cachedRaw) return cachedSnapshot;
    cachedRaw = raw;
    cachedSnapshot = parseSettings(raw);
    return cachedSnapshot;
  } catch {
    return cachedSnapshot;
  }
}

function getServerSnapshot(): AppSettings {
  return DEFAULT_SETTINGS;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SETTINGS_STORAGE_KEY || event.key === null) {
      emitChange();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function writeStoredSettings(next: AppSettings): void {
  const serialized = JSON.stringify(next);
  cachedRaw = serialized;
  cachedSnapshot = next;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, serialized);
  } catch {
    return;
  }
  emitChange();
}

export function resetStoredSettings(): void {
  cachedRaw = null;
  cachedSnapshot = DEFAULT_SETTINGS;
  try {
    window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
  } catch {
    return;
  }
  emitChange();
}

export function useAppSettings() {
  const settings = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    const current = getClientSnapshot();
    writeStoredSettings({ ...current, ...patch });
  }, []);

  const resetSettings = useCallback(() => {
    resetStoredSettings();
  }, []);

  return { settings, updateSettings, resetSettings };
}
