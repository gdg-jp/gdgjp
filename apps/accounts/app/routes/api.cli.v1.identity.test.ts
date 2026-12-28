import { beforeEach, describe, expect, it, vi } from "vitest";

const cliTokenMock = vi.hoisted(() => ({ findCliToken: vi.fn() }));
vi.mock("~/features/oauth/cli-token.server", () => ({
  findCliToken: cliTokenMock.findCliToken,
}));

const dbMock = vi.hoisted(() => ({
  getUserById: vi.fn(),
  listActiveChaptersForUser: vi.fn(),
}));

vi.mock("~/features/memberships/repository.server", () => ({
  listActiveChaptersForUser: dbMock.listActiveChaptersForUser,
}));
vi.mock("~/features/users/repository.server", () => ({
  getUserById: dbMock.getUserById,
}));

import { loader } from "./api.cli.v1.identity";

function loaderArgs(authorization?: string) {
  const headers = authorization ? { Authorization: authorization } : undefined;
  return {
    request: new Request("https://accounts.example/api/cli/v1/identity", { headers }),
    context: { cloudflare: { env: { DB: {} } } },
  } as never;
}

describe("GET /api/cli/v1/identity", () => {
  beforeEach(() => {
    cliTokenMock.findCliToken.mockReset();
    dbMock.getUserById.mockReset();
    dbMock.listActiveChaptersForUser.mockReset();
  });

  it("returns the user's image and isAdmin from the user table row for a valid gdg-cli token", async () => {
    cliTokenMock.findCliToken.mockResolvedValue({ userId: "user-1" });
    dbMock.getUserById.mockResolvedValue({
      id: "user-1",
      email: "organizer@example.com",
      name: "Organizer",
      image: "https://example.com/avatar.png",
      isAdmin: true,
    });
    dbMock.listActiveChaptersForUser.mockResolvedValue([
      { chapterId: 10, chapterSlug: "tokyo", role: "organizer" },
    ]);

    const response = await loader(loaderArgs("Bearer valid-cli-token"));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      user: {
        id: "user-1",
        email: "organizer@example.com",
        name: "Organizer",
        image: "https://example.com/avatar.png",
        isAdmin: true,
      },
      chapters: [{ chapterId: 10, chapterSlug: "tokyo", role: "organizer" }],
    });
  });

  it("rejects a token that lacks the CLI scope", async () => {
    cliTokenMock.findCliToken.mockResolvedValue(null);

    const response = await loader(loaderArgs("Bearer no-cli-scope-token"));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "invalid_token" });
    expect(dbMock.getUserById).not.toHaveBeenCalled();
  });

  it("rejects a missing Authorization header", async () => {
    cliTokenMock.findCliToken.mockResolvedValue(null);

    const response = await loader(loaderArgs());

    expect(response.status).toBe(401);
    expect(cliTokenMock.findCliToken).toHaveBeenCalledWith(expect.anything(), null);
  });

  it("returns 401 instead of 500 when the token's user row is missing", async () => {
    cliTokenMock.findCliToken.mockResolvedValue({ userId: "ghost-user" });
    dbMock.getUserById.mockResolvedValue(null);

    const response = await loader(loaderArgs("Bearer valid-cli-token"));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "invalid_token" });
    expect(dbMock.listActiveChaptersForUser).not.toHaveBeenCalled();
  });

  it("does not disguise a database failure as an invalid token", async () => {
    cliTokenMock.findCliToken.mockRejectedValue(new Error("D1 connection lost"));

    await expect(loader(loaderArgs("Bearer valid-cli-token"))).rejects.toThrow(
      "D1 connection lost",
    );
  });
});
