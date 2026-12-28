import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { action } from "./api.cli.logout";

function logoutWith(row: { id: string; refreshId: string | null; scopes: string } | null) {
  const run = vi.fn().mockResolvedValue({});
  const statements: string[] = [];
  const DB = {
    prepare(sql: string) {
      statements.push(sql);
      return { bind: () => ({ run, first: async () => row && { userId: "user-1", ...row } }) };
    },
  };
  const response = action({
    request: new Request("https://accounts.example/api/cli/logout", {
      method: "POST",
      headers: { Authorization: "Bearer access-token" },
    }),
    context: { cloudflare: { env: { DB } } },
  } as never);
  return { response, statements };
}

const CLI_SCOPES = '["openid","https://gdgs.jp/scopes/cli"]';

describe("CLI logout API", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("still revokes the login for released CLIs and names its successor", async () => {
    const { response, statements } = logoutWith({
      id: "access-1",
      refreshId: "refresh-1",
      scopes: CLI_SCOPES,
    });
    const { status, headers } = await response;
    expect(status).toBe(204);
    expect(headers.get("Deprecation")).toMatch(/^@\d+$/);
    expect(headers.get("Link")).toBe('</api/auth/oauth2/revoke>; rel="successor-version"');
    expect(statements[1]).toContain("DELETE FROM oauthRefreshToken");
  });

  it("deletes a lone access token", async () => {
    const { response, statements } = logoutWith({
      id: "access-1",
      refreshId: null,
      scopes: CLI_SCOPES,
    });
    expect((await response).status).toBe(204);
    expect(statements[1]).toContain("DELETE FROM oauthAccessToken");
  });

  it("rejects tokens without the CLI scope", async () => {
    for (const row of [
      null,
      { id: "a", refreshId: "r", scopes: '["openid"]' },
      { id: "a", refreshId: "r", scopes: "not json" },
    ]) {
      const { response, statements } = logoutWith(row);
      expect((await response).status).toBe(401);
      expect(statements).toHaveLength(1);
    }
  });
});
