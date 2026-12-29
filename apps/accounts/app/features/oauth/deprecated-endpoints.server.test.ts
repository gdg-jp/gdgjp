import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markDeprecated } from "./deprecated-endpoints.server";

describe("markDeprecated", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the response and adds the successor", async () => {
    const original = new Response("body", { status: 302, headers: { Location: "/next" } });
    original.headers.append("Set-Cookie", "a=1");
    original.headers.append("Set-Cookie", "b=2");
    const marked = markDeprecated(
      new Request("https://accounts.example/authorize"),
      original,
      "/api/auth/oauth2/authorize",
    );
    expect(marked.status).toBe(302);
    expect(marked.headers.get("Location")).toBe("/next");
    expect(marked.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(marked.headers.get("Deprecation")).toBe(`@${Date.parse("2026-12-28") / 1000}`);
    expect(marked.headers.get("Link")).toBe(
      '</api/auth/oauth2/authorize>; rel="successor-version"',
    );
    await expect(marked.text()).resolves.toBe("body");
  });

  it("logs which client called, without its secret or token", () => {
    const call = (url: string, authorization?: string) =>
      markDeprecated(
        new Request(url, { headers: authorization ? { authorization } : undefined }),
        new Response(),
        "/next",
      );
    call("https://accounts.example/authorize?client_id=app-a&state=private-state");
    call("https://accounts.example/oauth/token", `Basic ${btoa("app-b:private-secret")}`);
    call("https://accounts.example/userinfo", "Bearer private-token");

    const logged = vi.mocked(console.warn).mock.calls.map(([, details]) => details);
    expect(logged).toMatchObject([
      { path: "/authorize", clientId: "app-a" },
      { path: "/oauth/token", clientId: "app-b" },
      { path: "/userinfo", clientId: null },
    ]);
    expect(JSON.stringify(logged)).not.toContain("private-");
  });
});
