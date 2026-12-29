import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchChapterDirectory } from "./chapter-directory";

const TOKYO = { id: "1", slug: "tokyo", name: "GDG Tokyo", kind: "gdg", region: "kanto" };

function accounts(response: Response) {
  return {
    ACCOUNTS_URL: "https://accounts.example",
    ACCOUNTS: { fetch: vi.fn(async (_input: string, _init?: RequestInit) => response) },
  };
}

describe("fetchChapterDirectory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the directory through the binding and returns numeric IDs", async () => {
    const env = accounts(Response.json({ chapters: [{ ...TOKYO, email: "secret@example.com" }] }));
    await expect(fetchChapterDirectory(env)).resolves.toEqual([{ ...TOKYO, id: 1 }]);
    expect(env.ACCOUNTS.fetch).toHaveBeenCalledWith(
      "https://accounts.example/api/chapters/directory",
      { headers: { Accept: "application/json" } },
    );
  });

  it("forwards the search query", async () => {
    const env = accounts(Response.json({ chapters: [] }));
    await fetchChapterDirectory(env, "osa");
    expect(env.ACCOUNTS.fetch.mock.calls[0]?.[0]).toBe(
      "https://accounts.example/api/chapters/directory?q=osa",
    );
  });

  it("drops malformed chapters and keeps the rest", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const malformed = [
      null,
      { ...TOKYO, id: "abc" },
      { ...TOKYO, id: "0" },
      { ...TOKYO, slug: 1 },
      { ...TOKYO, name: null },
      { ...TOKYO, region: undefined },
      { ...TOKYO, kind: "other" },
    ];
    const env = accounts(Response.json({ chapters: [...malformed, TOKYO] }));
    await expect(fetchChapterDirectory(env)).resolves.toEqual([{ ...TOKYO, id: 1 }]);
    expect(console.error).toHaveBeenCalledTimes(malformed.length);
  });

  it("rejects a failed or non-directory response", async () => {
    await expect(
      fetchChapterDirectory(accounts(new Response("no", { status: 503 }))),
    ).rejects.toThrow(/503/);
    for (const body of [null, {}, { chapters: {} }]) {
      await expect(fetchChapterDirectory(accounts(Response.json(body)))).rejects.toThrow(
        /invalid payload/,
      );
    }
  });
});
