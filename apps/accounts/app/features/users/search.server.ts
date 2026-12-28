import { findAccessToken } from "~/features/oauth/access-token.server";
import type { RouteRequestArgs } from "~/lib/route-args";

type UserRow = { id: string; name: string; email: string; image: string | null };

export async function searchAccountUsers({ request, context }: RouteRequestArgs) {
  const { env } = context.cloudflare;
  const authorization = request.headers.get("Authorization");
  if (!(await findAccessToken(env.DB, authorization, env.SNS_CLIENT_ID))) return unauthorized();

  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 120) ?? "";
  if (!query) return Response.json({ users: [] });

  const pattern = `%${query}%`;
  const result = await env.DB.prepare(
    `SELECT id, name, email, image
     FROM "user"
     WHERE name LIKE ? COLLATE NOCASE OR email LIKE ? COLLATE NOCASE
     ORDER BY name COLLATE NOCASE, email COLLATE NOCASE
     LIMIT 12`,
  )
    .bind(pattern, pattern)
    .all<UserRow>();

  return Response.json({ users: result.results });
}

function unauthorized(): Response {
  return Response.json({ error: "invalid_token" }, { status: 401 });
}
