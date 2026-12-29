import { decryptRefreshToken } from "~/features/google-workspace/encryption.server";
import {
  getWorkspaceConnection,
  recordTokenVendAudit,
  reencryptWorkspaceConnectionIfStale,
  refreshWorkspaceAccessToken,
  reserveTokenVendQuota,
} from "~/features/google-workspace/google-workspace.server";
import { findCliToken } from "~/features/oauth/cli-token.server";
import type { RouteRequestArgs } from "~/lib/route-args";

/**
 * Privileged token-vending endpoint: exchanges a caller-specified user's
 * stored Google Workspace refresh token for a short-lived access token.
 * Never returns the refresh token. Gated to the single pre-registered
 * `gdgagent-svc` GDG identity (env.AGENTS_SERVICE_ACCOUNT_USER_ID) — this is
 * an allowlist of one caller, not "any signed-in user can mint tokens for
 * anyone". The target userId is caller-supplied because the caller here is a
 * trusted privileged service (Phase 3's xangi authz-server), not a
 * sandboxed slot — see docs/plans/agents-local-gws/01-accounts-workspace-link.md.
 */
export async function vendWorkspaceToken({ request, context }: RouteRequestArgs) {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const env = context.cloudflare.env;

  const caller = await findCliToken(env, request.headers.get("Authorization"));
  if (!caller) return jsonError(401, "unauthorized");

  const body = await request.json().catch(() => null);
  const targetUserId =
    body && typeof body === "object" && "userId" in body && typeof body.userId === "string"
      ? body.userId
      : null;
  if (!targetUserId) return jsonError(400, "invalid_request", "userId is required");

  if (caller.userId !== env.AGENTS_SERVICE_ACCOUNT_USER_ID) {
    await recordTokenVendAudit(env.DB, caller.userId, targetUserId, "forbidden_caller");
    return jsonError(403, "forbidden");
  }

  if (!(await reserveTokenVendQuota(env.DB, caller.userId))) {
    await recordTokenVendAudit(env.DB, caller.userId, targetUserId, "rate_limited");
    return jsonError(429, "rate_limited");
  }

  const connection = await getWorkspaceConnection(env.DB, targetUserId);
  if (!connection || connection.revokedAt) {
    await recordTokenVendAudit(env.DB, caller.userId, targetUserId, "not_connected");
    return jsonError(404, "not_connected");
  }

  const refreshToken = await decryptRefreshToken(
    env,
    targetUserId,
    connection.encryptionKeyVersion,
    connection.refreshTokenCiphertext,
    connection.refreshTokenNonce,
  );
  const refreshed = await refreshWorkspaceAccessToken(env, refreshToken);
  if (!refreshed.ok) {
    await recordTokenVendAudit(env.DB, caller.userId, targetUserId, "google_error");
    return jsonError(502, "google_error");
  }

  await reencryptWorkspaceConnectionIfStale(env, env.DB, targetUserId, connection, refreshToken);
  await recordTokenVendAudit(env.DB, caller.userId, targetUserId, "ok");
  return Response.json(
    { access_token: refreshed.accessToken, expires_in: refreshed.expiresIn },
    { headers: { "Cache-Control": "no-store" } },
  );
}

function jsonError(status: number, error: string, description?: string): Response {
  return Response.json(
    { error, ...(description ? { error_description: description } : {}) },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
