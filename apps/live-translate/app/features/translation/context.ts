import type { ContextPreset } from "~/features/subtitles/types";
import {
  MAX_CUSTOM_VOCABULARY_ITEMS,
  MAX_CUSTOM_VOCABULARY_TERM_LENGTH,
  MAX_SYSTEM_INSTRUCTION_LENGTH,
} from "./languages";

export interface ContextPresetValidation {
  systemInstruction: string;
  customVocabulary: string[];
  charCount: number;
  maxChars: number;
  remainingChars: number;
  overByChars: number;
  isOverLimit: boolean;
  hasContent: boolean;
}

const LIST_MARKER_PATTERN = /^[-*・•]\s*/;
const TERM_SPLIT_PATTERN = /\s*(?:->|→|=|:|：|\t)\s*/;

export function buildSystemInstruction(preset: ContextPreset): string {
  const sections: string[] = [];
  const title = preset.talkTitle.trim();
  const topic = preset.topicSummary.trim();
  const glossary = preset.glossaryText.trim();

  if (title.length > 0) {
    sections.push(`Title: ${title}`);
  }
  if (topic.length > 0) {
    sections.push(`Context:\n${topic}`);
  }
  if (glossary.length > 0) {
    sections.push(`Glossary:\n${glossary}`);
  }

  return sections.join("\n\n");
}

export function extractCustomVocabulary(glossaryText: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];

  for (const rawLine of glossaryText.split(/\r?\n/)) {
    const stripped = rawLine.trim().replace(LIST_MARKER_PATTERN, "");
    if (stripped.length === 0) continue;

    const candidates = stripped.split(TERM_SPLIT_PATTERN);
    const primary = candidates[0]?.trim() ?? "";
    if (primary.length === 0 || primary.length > MAX_CUSTOM_VOCABULARY_TERM_LENGTH) {
      continue;
    }
    if (seen.has(primary)) continue;
    seen.add(primary);
    terms.push(primary);
    if (terms.length >= MAX_CUSTOM_VOCABULARY_ITEMS) {
      break;
    }
  }

  return terms;
}

export function validateContextPreset(preset: ContextPreset): ContextPresetValidation {
  const systemInstruction = buildSystemInstruction(preset);
  const customVocabulary = extractCustomVocabulary(preset.glossaryText);
  const charCount = systemInstruction.length;
  const maxChars = MAX_SYSTEM_INSTRUCTION_LENGTH;
  const overByChars = Math.max(0, charCount - maxChars);

  return {
    systemInstruction,
    customVocabulary,
    charCount,
    maxChars,
    remainingChars: Math.max(0, maxChars - charCount),
    overByChars,
    isOverLimit: overByChars > 0,
    hasContent: charCount > 0,
  };
}
