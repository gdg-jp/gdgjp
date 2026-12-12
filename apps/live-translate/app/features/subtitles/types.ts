export type AudioSourceType = "mic" | "tab";

export type DisplayFilterMode = "both" | "source-only" | "target-only" | "ja-only" | "en-only";

export type SubtitleLayoutMode = "stacked" | "two-column" | "compact";

export interface SubtitleEntry {
  id: string;
  timestamp: number;
  sourceText: string;
  translatedText: string;
  targetLanguageCode: string;
  isFinal: boolean;
}

export interface DisplaySettings {
  filterMode: DisplayFilterMode;
  layoutMode: SubtitleLayoutMode;
  fontSizePx: number;
  autoScroll: boolean;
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

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  filterMode: "both",
  layoutMode: "stacked",
  fontSizePx: DEFAULT_FONT_SIZE_PX,
  autoScroll: true,
};
