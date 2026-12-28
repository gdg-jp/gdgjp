import type { DirectoryService } from "@gdgjp/gdg-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireSnsAccess } from "~/features/auth/access.server";
import { searchContributorCandidates } from "./candidates.server";

vi.mock("~/features/auth/access.server", () => ({ requireSnsAccess: vi.fn() }));

const ALICE = { name: "Alice", email: "Alice@example.com", image: null };
const BOB = { name: "Bob", email: "bob@example.com", image: "https://lh3.example/bob" };
const searchUsers = vi.fn<DirectoryService["searchUsers"]>();

function signInAs(role: "organizer" | "member" | "contributor", isAdmin = false) {
  vi.mocked(requireSnsAccess).mockResolvedValue({
    user: { id: "local-1", email: "me@example.com", name: "Me", image: null, isAdmin },
    chapter: { chapterId: 7, chapterSlug: "gdg-tokyo", role },
    chapters: [],
  });
}

function makeEnv({ subject = "accounts-1" as string | null, contributors = [] as string[] } = {}) {
  return {
    DB: {
      prepare: (sql: string) => ({
        bind: (value: unknown) => ({
          first: async () => {
            expect(sql).toContain("oidc_subject");
            expect(value).toBe("local-1");
            return { oidc_subject: subject };
          },
          all: async () => {
            expect(value).toBe(7);
            return { results: contributors.map((user_email) => ({ user_email })) };
          },
        }),
      }),
    },
    ACCOUNTS_DIRECTORY: { searchUsers },
  } as unknown as Env;
}

function search(query: string, env = makeEnv()) {
  const url = `https://sns.example/api/contributor-candidates?q=${encodeURIComponent(query)}`;
  return searchContributorCandidates(new Request(url), env);
}

beforeEach(() => {
  searchUsers.mockReset().mockResolvedValue({ ok: true, users: [ALICE, BOB] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  signInAs("organizer");
});

describe("searchContributorCandidates", () => {
  it("searches Accounts as the signed-in user and leaves out existing contributors", async () => {
    const response = await search("  example ", makeEnv({ contributors: ["alice@EXAMPLE.com"] }));

    expect(searchUsers).toHaveBeenCalledWith({ actorSub: "accounts-1", query: "example" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ candidates: [BOB], error: null });
  });

  it("does not call Accounts for a blank query", async () => {
    const response = await search("   ");

    expect(await response.json()).toEqual({ candidates: [], error: null });
    expect(searchUsers).not.toHaveBeenCalled();
  });

  it("cuts the query to the length Accounts accepts", async () => {
    await search("a".repeat(130));

    expect(searchUsers.mock.calls[0]?.[0].query).toBe("a".repeat(120));
  });

  it.each(["member", "contributor"] as const)("refuses a %s", async (role) => {
    signInAs(role);

    await expect(search("example")).rejects.toMatchObject({ status: 403 });
    expect(searchUsers).not.toHaveBeenCalled();
  });

  it("lets a super admin search without an organizer role", async () => {
    signInAs("member", true);

    expect((await search("example")).status).toBe(200);
  });

  it("reports a refusal by Accounts separately from an outage", async () => {
    searchUsers.mockResolvedValue({ ok: false, code: "forbidden" });
    const refused = await search("example");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ candidates: [], error: "accounts_search_forbidden" });

    searchUsers.mockResolvedValue({ ok: false, code: "internal_error" });
    const failed = await search("example");
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ candidates: [], error: "accounts_search_failed" });

    searchUsers.mockRejectedValue(new Error("worker unavailable"));
    expect((await search("example")).status).toBe(502);
  });

  it("does not call Accounts when the local user has no linked sub", async () => {
    const response = await search("example", makeEnv({ subject: null }));

    expect(response.status).toBe(403);
    expect(searchUsers).not.toHaveBeenCalled();
  });
});
