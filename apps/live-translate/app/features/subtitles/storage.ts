import {
  DEFAULT_TARGET_LANGUAGE,
  isSupportedTargetLanguage,
} from "~/features/translation/languages";
import {
  type AudienceDisplaySettings,
  type BidirectionalInputRouting,
  type BidirectionalSettings,
  type ContextPreset,
  DEFAULT_AUDIENCE_DISPLAY_SETTINGS,
  DEFAULT_BIDIRECTIONAL_SETTINGS,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_VAD_SETTINGS,
  type DirectionAudioSourceConfig,
  type DisplayFilterMode,
  type DisplaySettings,
  EMPTY_CONTEXT_PRESET,
  MAX_FONT_SIZE_PX,
  MAX_VAD_THRESHOLD,
  MIN_FONT_SIZE_PX,
  MIN_VAD_THRESHOLD,
  type ScreenViewPreset,
  type SubtitleLayoutMode,
  type VadSettings,
  type ViewerRolePreset,
} from "./types";

const DISPLAY_SETTINGS_KEY = "gdg-live-translate:display-settings";
const TARGET_LANGUAGE_KEY = "gdg-live-translate:target-language";
const CONTEXT_PRESET_KEY = "gdg-live-translate:context-preset";
const VAD_SETTINGS_KEY = "gdg-live-translate:vad-settings";
const BIDIRECTIONAL_SETTINGS_KEY = "gdg-live-translate:bidirectional-settings";
const AUDIENCE_DISPLAY_SETTINGS_KEY = "gdg-live-translate:audience-display-settings";

const VALID_FILTER_MODES = new Set<DisplayFilterMode>([
  "both",
  "source-only",
  "target-only",
  "ja-only",
  "en-only",
  "lang-a-only",
  "lang-b-only",
]);

const VALID_LAYOUT_MODES = new Set<SubtitleLayoutMode>(["stacked", "two-column", "compact"]);
const VALID_SCREEN_VIEW_PRESETS = new Set<ScreenViewPreset>(["sync", "both", "lang-a", "lang-b"]);
const VALID_VIEWER_ROLE_PRESETS = new Set<ViewerRolePreset>(["both", "lang-a", "lang-b"]);

const listeners = new Set<() => void>();
let cachedRawSettings: string | null | undefined;
let cachedParsedSettings: DisplaySettings = DEFAULT_DISPLAY_SETTINGS;
let cachedRawContextPreset: string | null | undefined;
let cachedParsedContextPreset: ContextPreset = EMPTY_CONTEXT_PRESET;
let cachedRawVadSettings: string | null | undefined;
let cachedParsedVadSettings: VadSettings = DEFAULT_VAD_SETTINGS;
let cachedRawBidirectionalSettings: string | null | undefined;
let cachedParsedBidirectionalSettings: BidirectionalSettings = DEFAULT_BIDIRECTIONAL_SETTINGS;
let cachedRawAudienceDisplaySettings: string | null | undefined;
let cachedParsedAudienceDisplaySettings: AudienceDisplaySettings =
  DEFAULT_AUDIENCE_DISPLAY_SETTINGS;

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
        event.key === CONTEXT_PRESET_KEY ||
        event.key === VAD_SETTINGS_KEY ||
        event.key === BIDIRECTIONAL_SETTINGS_KEY ||
        event.key === AUDIENCE_DISPLAY_SETTINGS_KEY ||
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

export function clampVadThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VAD_SETTINGS.threshold;
  const clamped = Math.min(MAX_VAD_THRESHOLD, Math.max(MIN_VAD_THRESHOLD, value));
  return Math.round(clamped * 100) / 100;
}

function clampSilenceHoldMs(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VAD_SETTINGS.silenceHoldMs;
  return Math.min(10000, Math.max(500, Math.round(value)));
}

function clampPreRollChunks(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VAD_SETTINGS.preRollChunks;
  return Math.min(15, Math.max(0, Math.round(value)));
}

function clampAutoPauseMinutes(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VAD_SETTINGS.autoPauseMinutes;
  return Math.min(60, Math.max(0, Math.round(value)));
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

function parseVadSettingsRaw(raw: string | null): VadSettings {
  if (!raw) return DEFAULT_VAD_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<VadSettings>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_VAD_SETTINGS.enabled,
      threshold:
        typeof parsed.threshold === "number"
          ? clampVadThreshold(parsed.threshold)
          : DEFAULT_VAD_SETTINGS.threshold,
      silenceHoldMs:
        typeof parsed.silenceHoldMs === "number"
          ? clampSilenceHoldMs(parsed.silenceHoldMs)
          : DEFAULT_VAD_SETTINGS.silenceHoldMs,
      preRollChunks:
        typeof parsed.preRollChunks === "number"
          ? clampPreRollChunks(parsed.preRollChunks)
          : DEFAULT_VAD_SETTINGS.preRollChunks,
      autoPauseMinutes:
        typeof parsed.autoPauseMinutes === "number"
          ? clampAutoPauseMinutes(parsed.autoPauseMinutes)
          : DEFAULT_VAD_SETTINGS.autoPauseMinutes,
    };
  } catch {
    return DEFAULT_VAD_SETTINGS;
  }
}

export function loadVadSettings(storage?: Pick<Storage, "getItem"> | null): VadSettings {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return DEFAULT_VAD_SETTINGS;
  try {
    return parseVadSettingsRaw(target.getItem(VAD_SETTINGS_KEY));
  } catch {
    return DEFAULT_VAD_SETTINGS;
  }
}

export function getVadSettingsSnapshot(): VadSettings {
  if (typeof window === "undefined") return DEFAULT_VAD_SETTINGS;
  try {
    const raw = window.localStorage.getItem(VAD_SETTINGS_KEY);
    if (raw === cachedRawVadSettings) {
      return cachedParsedVadSettings;
    }
    cachedRawVadSettings = raw;
    cachedParsedVadSettings = parseVadSettingsRaw(raw);
    return cachedParsedVadSettings;
  } catch {
    return DEFAULT_VAD_SETTINGS;
  }
}

export function getServerVadSettingsSnapshot(): VadSettings {
  return DEFAULT_VAD_SETTINGS;
}

export function saveVadSettings(
  settings: VadSettings,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const normalized: VadSettings = {
    enabled: Boolean(settings.enabled),
    threshold: clampVadThreshold(settings.threshold),
    silenceHoldMs: clampSilenceHoldMs(settings.silenceHoldMs),
    preRollChunks: clampPreRollChunks(settings.preRollChunks),
    autoPauseMinutes: clampAutoPauseMinutes(settings.autoPauseMinutes),
  };
  const serialized = JSON.stringify(normalized);
  if (!storage) {
    cachedRawVadSettings = serialized;
    cachedParsedVadSettings = normalized;
  }
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(VAD_SETTINGS_KEY, serialized);
  } catch {}
  if (!storage) {
    emitStorageChange();
  }
}

function normalizeDirectionAudioConfig(
  raw: Partial<DirectionAudioSourceConfig> | undefined,
): DirectionAudioSourceConfig {
  return {
    source: raw?.source === "tab" ? "tab" : "mic",
    deviceId: typeof raw?.deviceId === "string" ? raw.deviceId : "",
  };
}

function normalizeInputRouting(raw: unknown): BidirectionalInputRouting {
  return raw === "split" ? "split" : "shared";
}

function parseBidirectionalSettingsRaw(raw: string | null): BidirectionalSettings {
  if (!raw) return DEFAULT_BIDIRECTIONAL_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<BidirectionalSettings>;
    const languageA =
      typeof parsed.languageA === "string" && isSupportedTargetLanguage(parsed.languageA)
        ? parsed.languageA
        : DEFAULT_BIDIRECTIONAL_SETTINGS.languageA;
    const rawLanguageB =
      typeof parsed.languageB === "string" && isSupportedTargetLanguage(parsed.languageB)
        ? parsed.languageB
        : DEFAULT_BIDIRECTIONAL_SETTINGS.languageB;
    const languageB =
      rawLanguageB === languageA ? (languageA === "en" ? "ja" : "en") : rawLanguageB;
    return {
      mode: parsed.mode === "bidirectional" ? "bidirectional" : "one-way",
      languageA,
      languageB,
      autoPauseOppositeDirection:
        typeof parsed.autoPauseOppositeDirection === "boolean"
          ? parsed.autoPauseOppositeDirection
          : DEFAULT_BIDIRECTIONAL_SETTINGS.autoPauseOppositeDirection,
      inputRouting: normalizeInputRouting(parsed.inputRouting),
      inputToA: normalizeDirectionAudioConfig(parsed.inputToA),
      inputToB: normalizeDirectionAudioConfig(parsed.inputToB),
    };
  } catch {
    return DEFAULT_BIDIRECTIONAL_SETTINGS;
  }
}

export function loadBidirectionalSettings(
  storage?: Pick<Storage, "getItem"> | null,
): BidirectionalSettings {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return DEFAULT_BIDIRECTIONAL_SETTINGS;
  try {
    return parseBidirectionalSettingsRaw(target.getItem(BIDIRECTIONAL_SETTINGS_KEY));
  } catch {
    return DEFAULT_BIDIRECTIONAL_SETTINGS;
  }
}

export function getBidirectionalSettingsSnapshot(): BidirectionalSettings {
  if (typeof window === "undefined") return DEFAULT_BIDIRECTIONAL_SETTINGS;
  try {
    const raw = window.localStorage.getItem(BIDIRECTIONAL_SETTINGS_KEY);
    if (raw === cachedRawBidirectionalSettings) {
      return cachedParsedBidirectionalSettings;
    }
    cachedRawBidirectionalSettings = raw;
    cachedParsedBidirectionalSettings = parseBidirectionalSettingsRaw(raw);
    return cachedParsedBidirectionalSettings;
  } catch {
    return DEFAULT_BIDIRECTIONAL_SETTINGS;
  }
}

export function getServerBidirectionalSettingsSnapshot(): BidirectionalSettings {
  return DEFAULT_BIDIRECTIONAL_SETTINGS;
}

export function saveBidirectionalSettings(
  settings: BidirectionalSettings,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const languageA = isSupportedTargetLanguage(settings.languageA)
    ? settings.languageA
    : DEFAULT_BIDIRECTIONAL_SETTINGS.languageA;
  const rawLanguageB = isSupportedTargetLanguage(settings.languageB)
    ? settings.languageB
    : DEFAULT_BIDIRECTIONAL_SETTINGS.languageB;
  const languageB = rawLanguageB === languageA ? (languageA === "en" ? "ja" : "en") : rawLanguageB;
  const normalized: BidirectionalSettings = {
    mode: settings.mode === "bidirectional" ? "bidirectional" : "one-way",
    languageA,
    languageB,
    autoPauseOppositeDirection: Boolean(settings.autoPauseOppositeDirection),
    inputRouting: normalizeInputRouting(settings.inputRouting),
    inputToA: normalizeDirectionAudioConfig(settings.inputToA),
    inputToB: normalizeDirectionAudioConfig(settings.inputToB),
  };
  const serialized = JSON.stringify(normalized);
  if (!storage) {
    cachedRawBidirectionalSettings = serialized;
    cachedParsedBidirectionalSettings = normalized;
  }
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(BIDIRECTIONAL_SETTINGS_KEY, serialized);
  } catch {}
  if (!storage) {
    emitStorageChange();
  }
}

function parseAudienceDisplaySettingsRaw(raw: string | null): AudienceDisplaySettings {
  if (!raw) return DEFAULT_AUDIENCE_DISPLAY_SETTINGS;
  try {
    const parsed = JSON.parse(raw) as Partial<AudienceDisplaySettings>;
    return {
      projectorView:
        parsed.projectorView && VALID_SCREEN_VIEW_PRESETS.has(parsed.projectorView)
          ? parsed.projectorView
          : DEFAULT_AUDIENCE_DISPLAY_SETTINGS.projectorView,
      attendeeDefaultView:
        parsed.attendeeDefaultView && VALID_VIEWER_ROLE_PRESETS.has(parsed.attendeeDefaultView)
          ? parsed.attendeeDefaultView
          : DEFAULT_AUDIENCE_DISPLAY_SETTINGS.attendeeDefaultView,
      speakerDefaultView:
        parsed.speakerDefaultView && VALID_VIEWER_ROLE_PRESETS.has(parsed.speakerDefaultView)
          ? parsed.speakerDefaultView
          : DEFAULT_AUDIENCE_DISPLAY_SETTINGS.speakerDefaultView,
    };
  } catch {
    return DEFAULT_AUDIENCE_DISPLAY_SETTINGS;
  }
}

export function loadAudienceDisplaySettings(
  storage?: Pick<Storage, "getItem"> | null,
): AudienceDisplaySettings {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return DEFAULT_AUDIENCE_DISPLAY_SETTINGS;
  try {
    return parseAudienceDisplaySettingsRaw(target.getItem(AUDIENCE_DISPLAY_SETTINGS_KEY));
  } catch {
    return DEFAULT_AUDIENCE_DISPLAY_SETTINGS;
  }
}

export function getAudienceDisplaySettingsSnapshot(): AudienceDisplaySettings {
  if (typeof window === "undefined") return DEFAULT_AUDIENCE_DISPLAY_SETTINGS;
  try {
    const raw = window.localStorage.getItem(AUDIENCE_DISPLAY_SETTINGS_KEY);
    if (raw === cachedRawAudienceDisplaySettings) {
      return cachedParsedAudienceDisplaySettings;
    }
    cachedRawAudienceDisplaySettings = raw;
    cachedParsedAudienceDisplaySettings = parseAudienceDisplaySettingsRaw(raw);
    return cachedParsedAudienceDisplaySettings;
  } catch {
    return DEFAULT_AUDIENCE_DISPLAY_SETTINGS;
  }
}

export function getServerAudienceDisplaySettingsSnapshot(): AudienceDisplaySettings {
  return DEFAULT_AUDIENCE_DISPLAY_SETTINGS;
}

export function saveAudienceDisplaySettings(
  settings: AudienceDisplaySettings,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const normalized: AudienceDisplaySettings = {
    projectorView: VALID_SCREEN_VIEW_PRESETS.has(settings.projectorView)
      ? settings.projectorView
      : DEFAULT_AUDIENCE_DISPLAY_SETTINGS.projectorView,
    attendeeDefaultView: VALID_VIEWER_ROLE_PRESETS.has(settings.attendeeDefaultView)
      ? settings.attendeeDefaultView
      : DEFAULT_AUDIENCE_DISPLAY_SETTINGS.attendeeDefaultView,
    speakerDefaultView: VALID_VIEWER_ROLE_PRESETS.has(settings.speakerDefaultView)
      ? settings.speakerDefaultView
      : DEFAULT_AUDIENCE_DISPLAY_SETTINGS.speakerDefaultView,
  };
  const serialized = JSON.stringify(normalized);
  if (!storage) {
    cachedRawAudienceDisplaySettings = serialized;
    cachedParsedAudienceDisplaySettings = normalized;
  }
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(AUDIENCE_DISPLAY_SETTINGS_KEY, serialized);
  } catch {}
  if (!storage) {
    emitStorageChange();
  }
}

function parseContextPresetRaw(raw: string | null): ContextPreset {
  if (!raw) return EMPTY_CONTEXT_PRESET;
  try {
    const parsed = JSON.parse(raw) as Partial<ContextPreset>;
    return {
      talkTitle: typeof parsed.talkTitle === "string" ? parsed.talkTitle : "",
      topicSummary: typeof parsed.topicSummary === "string" ? parsed.topicSummary : "",
      glossaryText: typeof parsed.glossaryText === "string" ? parsed.glossaryText : "",
    };
  } catch {
    return EMPTY_CONTEXT_PRESET;
  }
}

export function loadContextPreset(storage?: Pick<Storage, "getItem"> | null): ContextPreset {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return EMPTY_CONTEXT_PRESET;
  try {
    return parseContextPresetRaw(target.getItem(CONTEXT_PRESET_KEY));
  } catch {
    return EMPTY_CONTEXT_PRESET;
  }
}

export function getContextPresetSnapshot(): ContextPreset {
  if (typeof window === "undefined") return EMPTY_CONTEXT_PRESET;
  try {
    const raw = window.localStorage.getItem(CONTEXT_PRESET_KEY);
    if (raw === cachedRawContextPreset) {
      return cachedParsedContextPreset;
    }
    cachedRawContextPreset = raw;
    cachedParsedContextPreset = parseContextPresetRaw(raw);
    return cachedParsedContextPreset;
  } catch {
    return EMPTY_CONTEXT_PRESET;
  }
}

export function getServerContextPresetSnapshot(): ContextPreset {
  return EMPTY_CONTEXT_PRESET;
}

export function saveContextPreset(
  preset: ContextPreset,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const normalized: ContextPreset = {
    talkTitle: preset.talkTitle,
    topicSummary: preset.topicSummary,
    glossaryText: preset.glossaryText,
  };
  const serialized = JSON.stringify(normalized);
  if (!storage) {
    cachedRawContextPreset = serialized;
    cachedParsedContextPreset = normalized;
  }
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    target.setItem(CONTEXT_PRESET_KEY, serialized);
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
