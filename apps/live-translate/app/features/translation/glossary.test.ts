import { describe, expect, it } from "vitest";
import { extractCustomVocabulary } from "./context";
import {
  MAX_GLOSSARY_TERMS,
  addGlossaryPair,
  addGlossaryTerm,
  parseGlossary,
  serializeGlossary,
} from "./glossary";

describe("glossary", () => {
  it("reads free-form memo text into terms and translation pairs", () => {
    expect(
      parseGlossary(
        "- GDG Japan\nDurable Objects = 状態付きオブジェクト\nWrangler -> ラングラー\n\n",
      ),
    ).toEqual({
      terms: ["GDG Japan"],
      pairs: [
        { source: "Durable Objects", target: "状態付きオブジェクト" },
        { source: "Wrangler", target: "ラングラー" },
      ],
    });
  });

  it("round-trips through the stored text and keeps vocabulary extraction", () => {
    const text = serializeGlossary({
      terms: ["Gemini", "DevFest"],
      pairs: [{ source: "Workers", target: "ワーカーズ" }],
    });
    expect(text).toBe("Gemini\nDevFest\nWorkers = ワーカーズ");
    expect(parseGlossary(text).pairs).toEqual([{ source: "Workers", target: "ワーカーズ" }]);
    expect(extractCustomVocabulary(text)).toEqual(["Gemini", "DevFest", "Workers"]);
  });

  it("ignores blank or duplicate terms and stops at the limit", () => {
    let glossary = addGlossaryTerm({ terms: [], pairs: [] }, "  Gemini ");
    glossary = addGlossaryTerm(glossary, "gemini");
    glossary = addGlossaryTerm(glossary, "   ");
    expect(glossary.terms).toEqual(["Gemini"]);

    for (let index = 0; index < MAX_GLOSSARY_TERMS + 5; index += 1) {
      glossary = addGlossaryTerm(glossary, `term-${index}`);
    }
    expect(glossary.terms).toHaveLength(MAX_GLOSSARY_TERMS);
  });

  it("replaces the translation when the same source is added again", () => {
    let glossary = addGlossaryPair({ terms: [], pairs: [] }, { source: "GDG", target: "ジー" });
    glossary = addGlossaryPair(glossary, { source: "gdg", target: "ジーディージー" });
    glossary = addGlossaryPair(glossary, { source: "Gemini", target: "" });
    expect(glossary.pairs).toEqual([{ source: "gdg", target: "ジーディージー" }]);
  });
});
