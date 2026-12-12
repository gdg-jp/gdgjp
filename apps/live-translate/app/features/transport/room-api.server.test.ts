import type { AuthUser } from "@gdgjp/gdg-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleCloseRoom, handleCreateRoom } from "./room-api.server";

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

function createFakeRoomEnv() {
  const initCalls: Array<{
    roomId: string;
    body: { publisherTokenHash: string; snapshot: unknown };
  }> = [];
  const closeCalls: string[] = [];

  const env = {
    APP_URL: "https://translate.gdgs.jp",
    SUBTITLE_ROOM: {
      getByName(name: string) {
        return {
          async fetch(input: RequestInfo | URL, init?: RequestInit) {
            const url = new URL(typeof input === "string" ? input : input.toString());
            if (url.pathname.endsWith("/init")) {
              const body = JSON.parse(String(init?.body ?? "{}")) as {
                publisherTokenHash: string;
                snapshot: unknown;
              };
              initCalls.push({ roomId: name, body });
              return Response.json({ ok: true });
            }
            if (url.pathname.endsWith("/close")) {
              closeCalls.push(name);
              return Response.json({ ok: true });
            }
            return new Response("Not Found", { status: 404 });
          },
        };
      },
    },
  } as unknown as Env;

  return { env, initCalls, closeCalls };
}

beforeEach(() => {
  mockGetSessionUser.mockReset();
  mockGetFreshClaims.mockReset();
  mockGetSessionUser.mockResolvedValue(ORGANIZER_USER);
  mockGetFreshClaims.mockResolvedValue({
    chapter: { chapterId: 1, chapterSlug: "tokyo", role: "organizer" },
    chapters: [{ chapterId: 1, chapterSlug: "tokyo", role: "organizer" }],
  });
});

describe("room creation and closure API handlers", () => {
  it("enforces HTTP method, CSRF headers, Content-Type, and organizer authorization on create", async () => {
    const { env } = createFakeRoomEnv();

    const getRes = await handleCreateRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms", { method: "GET" }),
    );
    expect(getRes.status).toBe(405);

    const crossSiteRes = await handleCreateRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        },
        body: "{}",
      }),
    );
    expect(crossSiteRes.status).toBe(403);

    const badOriginRes = await handleCreateRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example.com",
        },
        body: "{}",
      }),
    );
    expect(badOriginRes.status).toBe(403);

    const badContentTypeRes = await handleCreateRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      }),
    );
    expect(badContentTypeRes.status).toBe(415);

    mockGetFreshClaims.mockResolvedValue({
      chapter: { chapterId: 1, chapterSlug: "tokyo", role: "member" },
      chapters: [{ chapterId: 1, chapterSlug: "tokyo", role: "member" }],
    });
    const forbiddenRes = await handleCreateRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
    );
    expect(forbiddenRes.status).toBe(403);
  });

  it("creates an ephemeral room with SHA-256 publisher token hash and initializes Durable Object", async () => {
    const { env, initCalls } = createFakeRoomEnv();

    const response = await handleCreateRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://translate.gdgs.jp",
        },
        body: JSON.stringify({}),
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = (await response.json()) as { roomId: string; publisherToken: string };
    expect(payload.roomId).toMatch(/^[A-Za-z0-9_-]{8,32}$/);
    expect(payload.publisherToken.length).toBeGreaterThanOrEqual(32);

    expect(initCalls).toHaveLength(1);
    expect(initCalls[0]?.roomId).toBe(payload.roomId);
    expect(initCalls[0]?.body.publisherTokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("strips inputToA/inputToB deviceId from initial room snapshot before DO init", async () => {
    const { env, initCalls } = createFakeRoomEnv();

    const response = await handleCreateRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://translate.gdgs.jp",
        },
        body: JSON.stringify({
          snapshot: {
            entries: [],
            settings: {
              filterMode: "both",
              layoutMode: "stacked",
              fontSizePx: 32,
              autoScroll: true,
            },
            targetLanguageCode: "ja",
            isRunning: true,
            bidirectional: {
              mode: "bidirectional",
              languageA: "ja",
              languageB: "en",
              autoPauseOppositeDirection: true,
              inputRouting: "split",
              inputToA: { source: "mic", deviceId: "secret-mic-device" },
              inputToB: { source: "tab", deviceId: "secret-tab-device" },
            },
          },
        }),
      }),
    );

    expect(response.status).toBe(201);
    const snapshotJson = JSON.stringify(initCalls[0]?.body.snapshot ?? {});
    expect(snapshotJson).not.toContain("secret-mic-device");
    expect(snapshotJson).not.toContain("inputToA");
    expect(snapshotJson).not.toContain("inputRouting");
  });

  it("validates roomId and closes an active room for organizers", async () => {
    const { env, closeCalls } = createFakeRoomEnv();

    const invalidRes = await handleCloseRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms/bad!", {
        method: "DELETE",
      }),
      "bad!",
    );
    expect(invalidRes.status).toBe(400);

    const okRes = await handleCloseRoom(
      env,
      new Request("https://translate.gdgs.jp/api/rooms/validRoom_1", {
        method: "DELETE",
        headers: { Origin: "https://translate.gdgs.jp" },
      }),
      "validRoom_1",
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true });
    expect(closeCalls).toEqual(["validRoom_1"]);
  });
});
