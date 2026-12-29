import { findCliToken } from "~/features/oauth/cli-token.server";
import { markDeprecated } from "~/features/oauth/deprecated-endpoints.server";
import type { Route } from "./+types/api.cli.logout";

export async function action({ request, context }: Route.ActionArgs) {
  return markDeprecated(
    request,
    await logout(context.cloudflare.env, request),
    "/api/auth/oauth2/revoke",
  );
}

async function logout(env: Env, request: Request): Promise<Response> {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const grant = await findCliToken(env, request.headers.get("Authorization"));
  if (!grant) return Response.json({ error: "invalid_token" }, { status: 401 });

  if (grant.refreshId) {
    await env.DB.prepare("DELETE FROM oauthRefreshToken WHERE id = ?").bind(grant.refreshId).run();
  } else {
    await env.DB.prepare("DELETE FROM oauthAccessToken WHERE id = ?").bind(grant.id).run();
  }
  return new Response(null, { status: 204 });
}
