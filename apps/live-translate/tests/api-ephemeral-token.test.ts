import type { AuthUser } from "@gdgjp/gdg-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleEphemeralTokenRequest } from "~/features/translation/ephemeral-token.server";

const mockGetSessionUser = vi.fn();
const mockGetFreshClaims = vi.fn();

vi.mock("~/features/auth/auth.server", () => ({
  getAuth: () => ({
    getSessionUser: mockGetSessionUser,
    getFreshClaims: mockGetFreshClaims,
  }),
}));

const ORGANIZER_USER: AuthUser = {
  id: "u-org",
  email: "org@example.com",
  name: "Organizer",
  image: null,
  isAdmin: false,
};

const ENV = {
  APP_URL: "https://translate.gdgs.jp",
  GEMINI_API_KEY: "test-secret-key",
  GEMINI_LIVE_TRANSLATE_MODEL: "gemini-4-live-translate",
} as Env;

beforeEach(() => {
  mockGetSessionUser.mockReset();
  mockGetFreshClaims.mockReset();
});

describe("POST /api/auth/ephemeral-token handler", () => {
  it("T-16: returns 401 when unauthenticated and 403 when user is only a member", async () => {
    mockGetSessionUser.mockResolvedValue(null);
    const unauthRes = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetLanguageCode: "ja", echoTargetLanguage: false }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    mockGetSessionUser.mockResolvedValue(ORGANIZER_USER);
    mockGetFreshClaims.mockResolvedValue({
      chapter: { chapterId: 1, chapterSlug: "tokyo", role: "member" },
      chapters: [{ chapterId: 1, chapterSlug: "tokyo", role: "member" }],
    });

    const forbiddenRes = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetLanguageCode: "ja", echoTargetLanguage: false }),
      }),
    );
    expect(forbiddenRes.status).toBe(403);
  });

  it("T-17: returns 400 when systemInstruction exceeds 4000 characters", async () => {
    mockGetSessionUser.mockResolvedValue(ORGANIZER_USER);
    mockGetFreshClaims.mockResolvedValue({
      chapter: { chapterId: 1, chapterSlug: "tokyo", role: "organizer" },
      chapters: [{ chapterId: 1, chapterSlug: "tokyo", role: "organizer" }],
    });

    const fetchMock = vi.fn();
    const res = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetLanguageCode: "ja",
          echoTargetLanguage: false,
          systemInstruction: "x".repeat(4001),
        }),
      }),
      fetchMock as unknown as typeof fetch,
    );

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("T-15: issues ephemeral token for organizer with Cache-Control no-store", async () => {
    mockGetSessionUser.mockResolvedValue(ORGANIZER_USER);
    mockGetFreshClaims.mockResolvedValue({
      chapter: { chapterId: 1, chapterSlug: "tokyo", role: "organizer" },
      chapters: [{ chapterId: 1, chapterSlug: "tokyo", role: "organizer" }],
    });

    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        name: "auth_tokens/issued-token-1",
      }),
    );

    const res = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetLanguageCode: "en",
          echoTargetLanguage: true,
        }),
      }),
      fetchMock as unknown as typeof fetch,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const json = (await res.json()) as { token: string; model: string };
    expect(json.token).toBe("auth_tokens/issued-token-1");
    expect(json.model).toBe("gemini-4-live-translate");
  });

  it("rejects cross-origin, non-JSON, and oversized requests before issuing tokens", async () => {
    mockGetSessionUser.mockResolvedValue(ORGANIZER_USER);
    mockGetFreshClaims.mockResolvedValue({
      chapter: { chapterId: 1, chapterSlug: "tokyo", role: "organizer" },
      chapters: [{ chapterId: 1, chapterSlug: "tokyo", role: "organizer" }],
    });

    const fetchMock = vi.fn();

    const evilOriginRes = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ targetLanguageCode: "ja", echoTargetLanguage: false }),
      }),
      fetchMock as unknown as typeof fetch,
    );
    expect(evilOriginRes.status).toBe(403);

    const crossSiteRes = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({ targetLanguageCode: "ja", echoTargetLanguage: false }),
      }),
      fetchMock as unknown as typeof fetch,
    );
    expect(crossSiteRes.status).toBe(403);

    const nonJsonRes = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      }),
      fetchMock as unknown as typeof fetch,
    );
    expect(nonJsonRes.status).toBe(415);

    const oversizedRes = await handleEphemeralTokenRequest(
      ENV,
      new Request("https://translate.gdgs.jp/api/auth/ephemeral-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetLanguageCode: "ja",
          echoTargetLanguage: false,
          systemInstruction: "a".repeat(33 * 1024),
        }),
      }),
      fetchMock as unknown as typeof fetch,
    );
    expect(oversizedRes.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
