import { describe, expect, it } from "vitest";
import { EMPTY_CONTEXT_PRESET } from "~/features/subtitles/types";
import { buildSystemInstruction, extractCustomVocabulary, validateContextPreset } from "./context";
import { MAX_CUSTOM_VOCABULARY_ITEMS, MAX_SYSTEM_INSTRUCTION_LENGTH } from "./languages";

describe("pre-session context builder and validator", () => {
  it("returns empty string and zero counts for empty presets", () => {
    expect(buildSystemInstruction(EMPTY_CONTEXT_PRESET)).toBe("");
    expect(validateContextPreset(EMPTY_CONTEXT_PRESET)).toEqual({
      systemInstruction: "",
      customVocabulary: [],
      charCount: 0,
      maxChars: MAX_SYSTEM_INSTRUCTION_LENGTH,
      remainingChars: MAX_SYSTEM_INSTRUCTION_LENGTH,
      overByChars: 0,
      isOverLimit: false,
      hasContent: false,
    });
  });

  it("T-12: formats talk title, background summary, and glossary into systemInstruction", () => {
    const result = validateContextPreset({
      talkTitle: "Building Edge Apps on Cloudflare",
      topicSummary: "GDG DevFest keynote covering Workers and D1.",
      glossaryText:
        "- Durable Objects = 状態付きエッジ実行環境\n* Wrangler: Cloudflare CLI\nCloud Run",
    });

    expect(result.hasContent).toBe(true);
    expect(result.isOverLimit).toBe(false);
    expect(result.systemInstruction).toContain("Title: Building Edge Apps on Cloudflare");
    expect(result.systemInstruction).toContain(
      "Context:\nGDG DevFest keynote covering Workers and D1.",
    );
    expect(result.systemInstruction).toContain("Glossary:\n- Durable Objects");
    expect(result.customVocabulary).toEqual(["Durable Objects", "Wrangler", "Cloud Run"]);
  });

  it("deduplicates glossary terms and enforces customVocabulary limits", () => {
    const lines = Array.from({ length: MAX_CUSTOM_VOCABULARY_ITEMS + 10 }, (_, idx) => {
      if (idx === 1) return "Term0 -> Duplicate";
      return `Term${idx}：説明${idx}`;
    }).join("\n");

    const extracted = extractCustomVocabulary(`${lines}\n${"x".repeat(101)} -> too-long-term`);
    expect(extracted).toHaveLength(MAX_CUSTOM_VOCABULARY_ITEMS);
    expect(extracted[0]).toBe("Term0");
    expect(extracted).not.toContain("x".repeat(101));
  });

  it("T-13: detects when systemInstruction exceeds the 4,000-character limit", () => {
    const exactLimit = validateContextPreset({
      talkTitle: "",
      topicSummary: "a".repeat(MAX_SYSTEM_INSTRUCTION_LENGTH - "Context:\n".length),
      glossaryText: "",
    });
    expect(exactLimit.charCount).toBe(MAX_SYSTEM_INSTRUCTION_LENGTH);
    expect(exactLimit.isOverLimit).toBe(false);
    expect(exactLimit.overByChars).toBe(0);

    const overLimit = validateContextPreset({
      talkTitle: "",
      topicSummary: "a".repeat(MAX_SYSTEM_INSTRUCTION_LENGTH),
      glossaryText: "",
    });
    expect(overLimit.isOverLimit).toBe(true);
    expect(overLimit.overByChars).toBe("Context:\n".length);
  });
});
