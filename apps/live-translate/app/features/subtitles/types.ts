export type AudioSourceType = "mic" | "tab";

export type TranslationMode = "one-way" | "bidirectional";

export type DisplayFilterMode =
  | "both"
  | "source-only"
  | "target-only"
  | "ja-only"
  | "en-only"
  | "lang-a-only"
  | "lang-b-only";

export type SubtitleLayoutMode = "stacked" | "two-column" | "compact";

export function isSubtitleLayoutMode(value: unknown): value is SubtitleLayoutMode {
  return value === "stacked" || value === "two-column" || value === "compact";
}

export type ScreenViewPreset = "sync" | "both" | "lang-a" | "lang-b";

export type ViewerRolePreset = "both" | "lang-a" | "lang-b";

export interface SubtitleEntry {
  id: string;
  timestamp: number;
  sourceText: string;
  translatedText: string;
  sourceLanguageCode?: string;
  targetLanguageCode: string;
  isFinal: boolean;
}

export interface DisplaySettings {
  filterMode: DisplayFilterMode;
  layoutMode: SubtitleLayoutMode;
  fontSizePx: number;
  autoScroll: boolean;
}

export interface VadSettings {
  enabled: boolean;
  threshold: number;
  silenceHoldMs: number;
  preRollChunks: number;
  autoPauseMinutes: number;
}

export type BidirectionalInputRouting = "shared" | "split";

export interface DirectionAudioSourceConfig {
  source: AudioSourceType;
  deviceId: string;
}

export interface BidirectionalSettings {
  mode: TranslationMode;
  languageA: string;
  languageB: string;
  autoPauseOppositeDirection: boolean;
  inputRouting?: BidirectionalInputRouting;
  inputToA?: DirectionAudioSourceConfig;
  inputToB?: DirectionAudioSourceConfig;
}

export interface AudienceDisplaySettings {
  projectorView: ScreenViewPreset;
  attendeeDefaultView: ViewerRolePreset;
  speakerDefaultView: ViewerRolePreset;
}

export interface ContextPreset {
  talkTitle: string;
  topicSummary: string;
  glossaryText: string;
}

export const EMPTY_CONTEXT_PRESET: ContextPreset = {
  talkTitle: "",
  topicSummary: "",
  glossaryText: "",
};

export const MAX_SUBTITLE_ENTRIES = 200;
export const MIN_FONT_SIZE_PX = 16;
export const MAX_FONT_SIZE_PX = 72;
export const DEFAULT_FONT_SIZE_PX = 32;
export const MIN_VAD_THRESHOLD = 0.01;
export const MAX_VAD_THRESHOLD = 0.4;

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  filterMode: "both",
  layoutMode: "two-column",
  fontSizePx: DEFAULT_FONT_SIZE_PX,
  autoScroll: true,
};

export const DEFAULT_VAD_SETTINGS: VadSettings = {
  enabled: true,
  threshold: 0.03,
  silenceHoldMs: 2500,
  preRollChunks: 5,
  autoPauseMinutes: 0,
};

export const DEFAULT_BIDIRECTIONAL_SETTINGS: BidirectionalSettings = {
  mode: "bidirectional",
  languageA: "ja",
  languageB: "en",
  autoPauseOppositeDirection: true,
  inputRouting: "shared",
  inputToA: { source: "mic", deviceId: "" },
  inputToB: { source: "mic", deviceId: "" },
};

export const DEFAULT_AUDIENCE_DISPLAY_SETTINGS: AudienceDisplaySettings = {
  projectorView: "sync",
  attendeeDefaultView: "both",
  speakerDefaultView: "lang-b",
};
