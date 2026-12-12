import {
  DEFAULT_TARGET_LANGUAGE,
  isSupportedTargetLanguage,
} from "~/features/translation/languages";
import {
  DEFAULT_DISPLAY_SETTINGS,
  type DisplayFilterMode,
  type DisplaySettings,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
  type SubtitleLayoutMode,
} from "./types";

const DISPLAY_SETTINGS_KEY = "gdg-live-translate:display-settings";
const TARGET_LANGUAGE_KEY = "gdg-live-translate:target-language";

const VALID_FILTER_MODES = new Set<DisplayFilterMode>([
  "both",
  "source-only",
  "target-only",
  "ja-only",
  "en-only",
]);

const VALID_LAYOUT_MODES = new Set<SubtitleLayoutMode>(["stacked", "two-column", "compact"]);

const listeners = new Set<() => void>();
let cachedRawSettings: string | null | undefined;
let cachedParsedSettings: DisplaySettings = DEFAULT_DISPLAY_SETTINGS;

function emitStorageChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeStorage(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined") {
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === DISPLAY_SETTINGS_KEY ||
        event.key === TARGET_LANGUAGE_KEY ||
        event.key === null
      ) {
        listener();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }
  return () => {
    listeners.delete(listener);
  };
}

export function clampFontSizePx(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DISPLAY_SETTINGS.fontSizePx;
  return Math.min(MAX_FONT_SIZE_PX, Math.max(MIN_FONT_SIZE_PX, Math.round(value)));
}

function parseDisplaySettingsRaw(raw: string | null): DisplaySettings {
  if (!raw) return DEFAULT_DISPLAY_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<DisplaySettings>;
    return {
      filterMode:
        parsed.filterMode && VALID_FILTER_MODES.has(parsed.filterMode)
          ? parsed.filterMode
          : DEFAULT_DISPLAY_SETTINGS.filterMode,
      layoutMode:
        parsed.layoutMode && VALID_LAYOUT_MODES.has(parsed.layoutMode)
          ? parsed.layoutMode
          : DEFAULT_DISPLAY_SETTINGS.layoutMode,
      fontSizePx:
        typeof parsed.fontSizePx === "number"
          ? clampFontSizePx(parsed.fontSizePx)
          : DEFAULT_DISPLAY_SETTINGS.fontSizePx,
      autoScroll:
        typeof parsed.autoScroll === "boolean"
          ? parsed.autoScroll
          : DEFAULT_DISPLAY_SETTINGS.autoScroll,
    };
  } catch {
    return DEFAULT_DISPLAY_SETTINGS;
  }
}

export function loadDisplaySettings(storage?: Pick<Storage, "getItem"> | null): DisplaySettings {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return DEFAULT_DISPLAY_SETTINGS;
  try {
    return parseDisplaySettingsRaw(target.getItem(DISPLAY_SETTINGS_KEY));
  } catch {
    return DEFAULT_DISPLAY_SETTINGS;
  }
}

export function getDisplaySettingsSnapshot(): DisplaySettings {
  if (typeof window === "undefined") return DEFAULT_DISPLAY_SETTINGS;
  try {
    const raw = window.localStorage.getItem(DISPLAY_SETTINGS_KEY);
    if (raw === cachedRawSettings) {
      return cachedParsedSettings;
    }
    cachedRawSettings = raw;
    cachedParsedSettings = parseDisplaySettingsRaw(raw);
    return cachedParsedSettings;
  } catch {
    return DEFAULT_DISPLAY_SETTINGS;
  }
}

export function getServerDisplaySettingsSnapshot(): DisplaySettings {
  return DEFAULT_DISPLAY_SETTINGS;
}

export function saveDisplaySettings(
  settings: DisplaySettings,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const normalized: DisplaySettings = {
    ...settings,
    fontSizePx: clampFontSizePx(settings.fontSizePx),
  };
  const serialized = JSON.stringify(normalized);
  if (!storage) {
    cachedRawSettings = serialized;
    cachedParsedSettings = normalized;
  }
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(DISPLAY_SETTINGS_KEY, serialized);
  } catch {}
  if (!storage) {
    emitStorageChange();
  }
}

export function loadTargetLanguage(storage?: Pick<Storage, "getItem"> | null): string {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return DEFAULT_TARGET_LANGUAGE;
  try {
    const raw = target.getItem(TARGET_LANGUAGE_KEY);
    return raw && isSupportedTargetLanguage(raw) ? raw : DEFAULT_TARGET_LANGUAGE;
  } catch {
    return DEFAULT_TARGET_LANGUAGE;
  }
}

export function getTargetLanguageSnapshot(): string {
  return loadTargetLanguage();
}

export function getServerTargetLanguageSnapshot(): string {
  return DEFAULT_TARGET_LANGUAGE;
}

export function saveTargetLanguage(code: string, storage?: Pick<Storage, "setItem"> | null): void {
  if (!isSupportedTargetLanguage(code)) return;
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(TARGET_LANGUAGE_KEY, code);
  } catch {}
  if (!storage) {
    emitStorageChange();
  }
}
