import { sha256Base64Url } from "~/lib/crypto.server";

export type AccessTokenGrant = {
  id: string;
  userId: string;
  refreshId: string | null;
  scopes: string[];
};

export async function findAccessToken(
  db: D1Database,
  authorization: string | null,
  clientId: string,
): Promise<AccessTokenGrant | null> {
  const token = /^Bearer ([^\s]+)$/i.exec(authorization ?? "")?.[1];
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT id, userId, refreshId, scopes
       FROM oauthAccessToken
       WHERE token = ? AND clientId = ? AND expiresAt > ? AND revoked IS NULL AND userId IS NOT NULL
       LIMIT 1`,
    )
    .bind(await sha256Base64Url(token), clientId, new Date().toISOString())
    .first<{ id: string; userId: string; refreshId: string | null; scopes: string }>();
  return row && { ...row, scopes: parseScopes(row.scopes) };
}

function parseScopes(value: string): string[] {
  try {
    const scopes: unknown = JSON.parse(value);
    return Array.isArray(scopes) ? scopes.filter((scope) => typeof scope === "string") : [];
  } catch {
    return [];
  }
}
