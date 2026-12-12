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
      sourceLanguageCode?: string;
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

export interface BidirectionalLanguagePair {
  languageA: string;
  languageB: string;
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

const CJK_SPACING_PATTERN =
  /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。！？「」『』（）・])[ \t]+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。！？「」『』（）・])/gu;

export function removeCjkSpacing(text: string): string {
  return text.replace(CJK_SPACING_PATTERN, "$1");
}

function mergeText(current: string, incoming: string | undefined): string {
  if (!incoming) return current;
  return removeCjkSpacing(`${current}${incoming}`);
}

const SENTENCE_END_PATTERN = /[。！？.!?]["'」』)\]]*\s*$/;

function shouldAutoSegment(sourceText: string, translatedText: string): boolean {
  const sourceTrimmed = sourceText.trim();
  const targetTrimmed = translatedText.trim();
  const sourceEnded = SENTENCE_END_PATTERN.test(sourceTrimmed);
  const targetEnded = SENTENCE_END_PATTERN.test(targetTrimmed);

  if (sourceTrimmed.length >= 100 && targetTrimmed.length >= 45 && sourceEnded && targetEnded) {
    return true;
  }
  if (targetTrimmed.length >= 160 && targetEnded) {
    return true;
  }
  if (sourceTrimmed.length >= 240 && sourceEnded) {
    return true;
  }
  if (sourceTrimmed.length >= 450 || targetTrimmed.length >= 300) {
    return true;
  }
  return false;
}

export function resolveBidirectionalTexts(
  entry: SubtitleEntry,
  languageA: string,
  languageB: string,
): { textA: string; textB: string } {
  const source = entry.sourceText.trim();
  const translated = entry.translatedText.trim();

  if (entry.targetLanguageCode === languageA) {
    return {
      textA: translated,
      textB: source,
    };
  }
  if (entry.targetLanguageCode === languageB) {
    return {
      textA: source,
      textB: translated,
    };
  }
  return {
    textA: translated,
    textB: source,
  };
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

  const { delta, targetLanguageCode, sourceLanguageCode } = action;
  const hasText = Boolean(delta.sourceText || delta.interimSourceText || delta.translatedText);

  if (!hasText && !delta.isFinal) {
    return state;
  }

  const activeEntry = state.activeId
    ? state.entries.find((entry) => entry.id === state.activeId)
    : undefined;

  if (activeEntry && activeEntry.targetLanguageCode !== targetLanguageCode) {
    const finalizedEntries = state.entries.map((entry) =>
      entry.id === activeEntry.id ? { ...entry, isFinal: true } : entry,
    );
    if (!hasText) {
      return {
        ...state,
        entries: finalizedEntries,
        activeId: null,
      };
    }
    const nextSequence = state.sequence + 1;
    const id = `sub-${nextSequence}`;
    const nextSource = removeCjkSpacing(delta.sourceText ?? delta.interimSourceText ?? "");
    const nextTranslated = removeCjkSpacing(delta.translatedText ?? "");
    const finalized = delta.isFinal || shouldAutoSegment(nextSource, nextTranslated);
    const newEntry: SubtitleEntry = {
      id,
      timestamp: action.timestamp ?? Date.now(),
      sourceText: nextSource,
      translatedText: nextTranslated,
      ...(sourceLanguageCode ? { sourceLanguageCode } : {}),
      targetLanguageCode,
      isFinal: finalized,
    };
    return {
      entries: appendBounded(finalizedEntries, newEntry),
      activeId: finalized ? null : id,
      sequence: nextSequence,
    };
  }

  if (!state.activeId) {
    if (!hasText) {
      return state;
    }
    const nextSequence = state.sequence + 1;
    const id = `sub-${nextSequence}`;
    const nextSource = removeCjkSpacing(delta.sourceText ?? delta.interimSourceText ?? "");
    const nextTranslated = removeCjkSpacing(delta.translatedText ?? "");
    const finalized = delta.isFinal || shouldAutoSegment(nextSource, nextTranslated);
    const newEntry: SubtitleEntry = {
      id,
      timestamp: action.timestamp ?? Date.now(),
      sourceText: nextSource,
      translatedText: nextTranslated,
      ...(sourceLanguageCode ? { sourceLanguageCode } : {}),
      targetLanguageCode,
      isFinal: finalized,
    };
    return {
      entries: appendBounded(state.entries, newEntry),
      activeId: finalized ? null : id,
      sequence: nextSequence,
    };
  }

  let didFinalize = delta.isFinal;
  const updatedEntries = state.entries.map((entry) => {
    if (entry.id !== state.activeId) return entry;
    const nextSource = delta.sourceText
      ? mergeText(entry.sourceText, delta.sourceText)
      : delta.interimSourceText
        ? removeCjkSpacing(delta.interimSourceText)
        : entry.sourceText;
    const nextTranslated = mergeText(entry.translatedText, delta.translatedText);
    const finalized = delta.isFinal || shouldAutoSegment(nextSource, nextTranslated);
    if (finalized) {
      didFinalize = true;
    }
    return {
      ...entry,
      sourceText: nextSource,
      translatedText: nextTranslated,
      ...(sourceLanguageCode && !entry.sourceLanguageCode ? { sourceLanguageCode } : {}),
      isFinal: finalized ? true : entry.isFinal,
    };
  });

  return {
    ...state,
    entries: updatedEntries,
    activeId: didFinalize ? null : state.activeId,
  };
}

export function resolveSubtitleView(
  entry: SubtitleEntry,
  filterMode: DisplayFilterMode,
  bidirectionalPair?: BidirectionalLanguagePair,
): ResolvedSubtitleView {
  const source = entry.sourceText.trim();
  const translated = entry.translatedText.trim();

  if (filterMode === "lang-a-only" || filterMode === "lang-b-only") {
    if (bidirectionalPair) {
      const { textA, textB } = resolveBidirectionalTexts(
        entry,
        bidirectionalPair.languageA,
        bidirectionalPair.languageB,
      );
      const selectedText = filterMode === "lang-a-only" ? textA : textB;
      return {
        showSource: false,
        showTarget: selectedText.length > 0,
        sourceText: "",
        targetText: selectedText,
        usedTargetFallback: false,
      };
    }
    if (filterMode === "lang-a-only") {
      const targetText = translated.length > 0 ? translated : source;
      return {
        showSource: false,
        showTarget: targetText.length > 0,
        sourceText: "",
        targetText,
        usedTargetFallback: translated.length === 0 && source.length > 0,
      };
    }
    return {
      showSource: false,
      showTarget: source.length > 0,
      sourceText: "",
      targetText: source,
      usedTargetFallback: false,
    };
  }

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
