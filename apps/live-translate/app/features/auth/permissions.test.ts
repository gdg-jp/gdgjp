import { describe, expect, it } from "vitest";
import { canOperateTranslator, hasAnyChapter } from "./permissions";

describe("translator permissions", () => {
  it("T-16: allows admin or chapter organizer and denies regular member or chapterless user", () => {
    expect(
      canOperateTranslator({ isAdmin: false }, [
        { chapterId: 1, chapterSlug: "tokyo", role: "organizer" },
      ]),
    ).toBe(true);
    expect(
      canOperateTranslator({ isAdmin: true }, [
        { chapterId: 1, chapterSlug: "tokyo", role: "member" },
      ]),
    ).toBe(true);
    expect(
      canOperateTranslator({ isAdmin: false }, [
        { chapterId: 1, chapterSlug: "tokyo", role: "member" },
      ]),
    ).toBe(false);
    expect(canOperateTranslator({ isAdmin: false }, [])).toBe(false);
    expect(hasAnyChapter([])).toBe(false);
    expect(hasAnyChapter([{ chapterId: 1, chapterSlug: "tokyo", role: "member" }])).toBe(true);
  });
});
