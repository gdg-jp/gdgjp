import { createRequestHandler } from "react-router";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env?.MODE ?? "production",
);

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{8,32}$/;

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Content-Type-Options")) {
    headers.set("X-Content-Type-Options", "nosniff");
  }
  if (!headers.has("X-Frame-Options")) {
    headers.set("X-Frame-Options", "DENY");
  }
  if (!headers.has("Referrer-Policy")) {
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  if (!headers.has("Permissions-Policy")) {
    headers.set(
      "Permissions-Policy",
      "camera=(), geolocation=(), microphone=(self), display-capture=(self)",
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const roomMatch = /^\/ws\/rooms\/([^/]+)$/.exec(url.pathname);
    if (roomMatch && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const roomId = roomMatch[1];
      if (!ROOM_ID_PATTERN.test(roomId)) {
        return new Response("Invalid room id", { status: 400 });
      }
      return env.SUBTITLE_ROOM.getByName(roomId).fetch(request);
    }
    const response = await requestHandler(request, { cloudflare: { env, ctx } });
    return withSecurityHeaders(response);
  },
} satisfies ExportedHandler<Env>;

export { SubtitleRoom } from "./subtitle-room";
