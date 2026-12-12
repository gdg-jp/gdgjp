import { requireOperatorApiAccess } from "~/features/auth/access.server";
import {
  DEFAULT_AUDIENCE_DISPLAY_SETTINGS,
  DEFAULT_BIDIRECTIONAL_SETTINGS,
  DEFAULT_DISPLAY_SETTINGS,
} from "~/features/subtitles/types";
import {
  type SubtitleSyncState,
  isSubtitleSyncState,
  sanitizeSyncStateForShare,
} from "./transport";

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{8,32}$/;
const MAX_REQUEST_BODY_BYTES = 64 * 1024;

function resolveExpectedOrigin(env: Pick<Env, "APP_URL">, request: Request): string {
  const configured = env.APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {}
  }
  return new URL(request.url).origin;
}

function validateCsrfRequest(env: Pick<Env, "APP_URL">, request: Request): Response | null {
  const secFetchSite = request.headers.get("Sec-Fetch-Site")?.toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return Response.json(
      { error: "クロスオリジンからのリクエストは許可されていません。" },
      { status: 403 },
    );
  }

  const originHeader = request.headers.get("Origin");
  if (originHeader) {
    const expectedOrigin = resolveExpectedOrigin(env, request);
    if (originHeader !== expectedOrigin) {
      return Response.json(
        { error: "許可されていないオリジンからのリクエストです。" },
        { status: 403 },
      );
    }
  }
  return null;
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function handleCreateRoom(env: Env, request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ error: "POST メソッドのみ許可されています。" }, { status: 405 });
  }

  const csrfError = validateCsrfRequest(env, request);
  if (csrfError) return csrfError;

  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return Response.json(
      { error: "Content-Type は application/json を指定してください。" },
      { status: 415 },
    );
  }

  try {
    await requireOperatorApiAccess(env, request);
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: "認証エラーが発生しました。" }, { status: 500 });
  }

  let rawBody = "{}";
  try {
    rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BODY_BYTES) {
      return Response.json({ error: "リクエストサイズが大きすぎます。" }, { status: 413 });
    }
  } catch {
    return Response.json({ error: "リクエストボディを読み取れませんでした。" }, { status: 400 });
  }

  let parsedBody: { snapshot?: unknown } = {};
  if (rawBody.trim().length > 0) {
    try {
      parsedBody = JSON.parse(rawBody) as { snapshot?: unknown };
    } catch {
      return Response.json({ error: "JSON ボディを解析できませんでした。" }, { status: 400 });
    }
  }

  const initialSnapshot: SubtitleSyncState = sanitizeSyncStateForShare(
    isSubtitleSyncState(parsedBody.snapshot)
      ? parsedBody.snapshot
      : {
          entries: [],
          settings: DEFAULT_DISPLAY_SETTINGS,
          targetLanguageCode: "ja",
          isRunning: false,
          bidirectional: DEFAULT_BIDIRECTIONAL_SETTINGS,
          audienceDisplay: DEFAULT_AUDIENCE_DISPLAY_SETTINGS,
        },
  );

  const roomId = randomBase64Url(9);
  const publisherToken = randomBase64Url(32);
  const publisherTokenHash = await sha256Hex(publisherToken);

  const stub = env.SUBTITLE_ROOM.getByName(roomId);
  const initResponse = await stub.fetch("https://room.internal/init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      publisherTokenHash,
      snapshot: initialSnapshot,
    }),
  });

  if (!initResponse.ok) {
    return Response.json({ error: "共有ルームの初期化に失敗しました。" }, { status: 503 });
  }

  return Response.json(
    {
      roomId,
      publisherToken,
    },
    {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

export async function handleCloseRoom(
  env: Env,
  request: Request,
  roomId: string | undefined,
): Promise<Response> {
  if (request.method !== "DELETE" && request.method !== "POST") {
    return Response.json(
      { error: "DELETE または POST メソッドのみ許可されています。" },
      { status: 405 },
    );
  }

  const csrfError = validateCsrfRequest(env, request);
  if (csrfError) return csrfError;

  if (!roomId || !ROOM_ID_PATTERN.test(roomId)) {
    return Response.json({ error: "ルーム ID の形式が不正です。" }, { status: 400 });
  }

  try {
    await requireOperatorApiAccess(env, request);
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: "認証エラーが発生しました。" }, { status: 500 });
  }

  const stub = env.SUBTITLE_ROOM.getByName(roomId);
  await stub.fetch("https://room.internal/close", { method: "POST" });

  return Response.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
