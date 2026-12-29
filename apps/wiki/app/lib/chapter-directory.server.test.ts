import { describe, expect, it, vi } from "vitest";
import { loadChapterDirectory } from "./chapter-directory.server";

describe("loadChapterDirectory", () => {
  it("returns chapters under the string IDs the Wiki stores", async () => {
    const chapter = { id: "1", slug: "tokyo", name: "GDG Tokyo", kind: "gdg", region: "kanto" };
    const fetch = vi.fn(async (_input: string) => Response.json({ chapters: [chapter] }));

    await expect(
      loadChapterDirectory(
        { ACCOUNTS_URL: "https://accounts.example", ACCOUNTS: { fetch } },
        "tok",
      ),
    ).resolves.toEqual([chapter]);
    expect(fetch.mock.calls[0]?.[0]).toBe("https://accounts.example/api/chapters/directory?q=tok");
  });
});
