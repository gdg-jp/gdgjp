import type { D1Database } from "@cloudflare/workers-types";

export async function findAccountsSubject(
  db: D1Database,
  localUserId: string,
): Promise<string | null> {
  const row = await db
    .prepare(`SELECT oidc_subject FROM "user" WHERE id = ? LIMIT 1`)
    .bind(localUserId)
    .first<{ oidc_subject: string | null }>();
  return row?.oidc_subject || null;
}
