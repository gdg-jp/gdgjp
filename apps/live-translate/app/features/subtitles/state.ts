import type { TranscriptionDelta } from "~/features/translation/client";
import { type DisplayFilterMode, MAX_SUBTITLE_ENTRIES, type SubtitleEntry } from "./types";

export interface SubtitleState {
  entries: SubtitleEntry[];
  activeId: string | null;
  sequence: number;
}

export type SubtitleAction =
  | {
      type: "delta";
      delta: TranscriptionDelta;
      targetLanguageCode: string;
      timestamp?: number;
    }
  | { type: "finalize-active" }
  | { type: "clear" };

export interface ResolvedSubtitleView {
  showSource: boolean;
  showTarget: boolean;
  sourceText: string;
  targetText: string;
  usedTargetFallback: boolean;
}

export const INITIAL_SUBTITLE_STATE: SubtitleState = {
  entries: [],
  activeId: null,
  sequence: 0,
};

function appendBounded(entries: SubtitleEntry[], nextEntry: SubtitleEntry): SubtitleEntry[] {
  const combined = [...entries, nextEntry];
  if (combined.length <= MAX_SUBTITLE_ENTRIES) {
    return combined;
  }
  return combined.slice(combined.length - MAX_SUBTITLE_ENTRIES);
}

function mergeText(current: string, incoming: string | undefined): string {
  if (!incoming) return current;
  return `${current}${incoming}`;
}

export function subtitleReducer(state: SubtitleState, action: SubtitleAction): SubtitleState {
  if (action.type === "clear") {
    return { entries: [], activeId: null, sequence: state.sequence };
  }

  if (action.type === "finalize-active") {
    if (!state.activeId) return state;
    return {
      ...state,
      activeId: null,
      entries: state.entries.map((entry) =>
        entry.id === state.activeId ? { ...entry, isFinal: true } : entry,
      ),
    };
  }

  const { delta, targetLanguageCode } = action;
  const hasText = Boolean(delta.sourceText || delta.interimSourceText || delta.translatedText);

  if (!hasText && !delta.isFinal) {
    return state;
  }

  if (!state.activeId) {
    if (!hasText) {
      return state;
    }
    const nextSequence = state.sequence + 1;
    const id = `sub-${nextSequence}`;
    const newEntry: SubtitleEntry = {
      id,
      timestamp: action.timestamp ?? Date.now(),
      sourceText: delta.sourceText ?? delta.interimSourceText ?? "",
      translatedText: delta.translatedText ?? "",
      targetLanguageCode,
      isFinal: delta.isFinal,
    };
    return {
      entries: appendBounded(state.entries, newEntry),
      activeId: delta.isFinal ? null : id,
      sequence: nextSequence,
    };
  }

  const updatedEntries = state.entries.map((entry) => {
    if (entry.id !== state.activeId) return entry;
    const nextSource = delta.sourceText
      ? mergeText(entry.sourceText, delta.sourceText)
      : delta.interimSourceText
        ? delta.interimSourceText
        : entry.sourceText;
    const nextTranslated = mergeText(entry.translatedText, delta.translatedText);
    return {
      ...entry,
      sourceText: nextSource,
      translatedText: nextTranslated,
      isFinal: delta.isFinal ? true : entry.isFinal,
    };
  });

  return {
    ...state,
    entries: updatedEntries,
    activeId: delta.isFinal ? null : state.activeId,
  };
}

export function resolveSubtitleView(
  entry: SubtitleEntry,
  filterMode: DisplayFilterMode,
): ResolvedSubtitleView {
  const source = entry.sourceText.trim();
  const translated = entry.translatedText.trim();

  if (filterMode === "source-only") {
    return {
      showSource: source.length > 0,
      showTarget: false,
      sourceText: source,
      targetText: "",
      usedTargetFallback: false,
    };
  }

  if (filterMode === "target-only") {
    if (translated.length > 0) {
      return {
        showSource: false,
        showTarget: true,
        sourceText: "",
        targetText: translated,
        usedTargetFallback: false,
      };
    }
    return {
      showSource: false,
      showTarget: source.length > 0,
      sourceText: "",
      targetText: source,
      usedTargetFallback: source.length > 0,
    };
  }

  if (filterMode === "ja-only" || filterMode === "en-only") {
    const wantedLanguage = filterMode === "ja-only" ? "ja" : "en";
    if (entry.targetLanguageCode === wantedLanguage) {
      if (translated.length > 0) {
        return {
          showSource: false,
          showTarget: true,
          sourceText: "",
          targetText: translated,
          usedTargetFallback: false,
        };
      }
      return {
        showSource: false,
        showTarget: source.length > 0,
        sourceText: "",
        targetText: source,
        usedTargetFallback: source.length > 0,
      };
    }
    return {
      showSource: source.length > 0,
      showTarget: false,
      sourceText: source,
      targetText: "",
      usedTargetFallback: false,
    };
  }

  return {
    showSource: source.length > 0,
    showTarget: translated.length > 0,
    sourceText: source,
    targetText: translated,
    usedTargetFallback: false,
  };
}
