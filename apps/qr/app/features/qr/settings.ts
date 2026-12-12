import { useSyncExternalStore } from "react";
import type { AppSettings } from "./types";

export const SETTINGS_STORAGE_KEY = "gdgjp_qr_settings_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  activeTab: "text",
  seedColor: "#1B6EF3",
  themeMode: "system",
  colorVariant: "vibrant",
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
      activeTab: parsed.activeTab === "wifi" ? "wifi" : "text",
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

export type SettingsStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SettingsStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): AppSettings;
  update(patch: Partial<AppSettings>): void;
  reset(): void;
}

function attempt(action: () => void): boolean {
  try {
    action();
    return true;
  } catch {
    return false;
  }
}

export function createSettingsStore(storage: () => SettingsStorage): SettingsStore {
  const listeners = new Set<() => void>();
  let snapshot: AppSettings | null = null;

  const read = () => {
    try {
      return parseSettings(storage().getItem(SETTINGS_STORAGE_KEY));
    } catch {
      return DEFAULT_SETTINGS;
    }
  };

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== SETTINGS_STORAGE_KEY && event.key !== null) return;
    snapshot = read();
    emit();
  };

  const getSnapshot = () => {
    snapshot ??= read();
    return snapshot;
  };

  const commit = (next: AppSettings, persist: (target: SettingsStorage) => void) => {
    snapshot = next;
    attempt(() => persist(storage()));
    emit();
  };

  return {
    subscribe(listener) {
      if (listeners.size === 0 && typeof window !== "undefined") {
        window.addEventListener("storage", onStorage);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && typeof window !== "undefined") {
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    getSnapshot,
    update(patch) {
      const next = { ...getSnapshot(), ...patch };
      commit(next, (target) => target.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next)));
    },
    reset() {
      commit(DEFAULT_SETTINGS, (target) => target.removeItem(SETTINGS_STORAGE_KEY));
    },
  };
}

const browserSettings = createSettingsStore(() => window.localStorage);

function getServerSnapshot(): AppSettings {
  return DEFAULT_SETTINGS;
}

export function useAppSettings() {
  const settings = useSyncExternalStore(
    browserSettings.subscribe,
    browserSettings.getSnapshot,
    getServerSnapshot,
  );
  return {
    settings,
    updateSettings: browserSettings.update,
    resetSettings: browserSettings.reset,
  };
}
