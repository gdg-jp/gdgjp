import { sanitizeAvatarUrl } from "./avatar-url";

export const MAX_AVATAR_USER_IDS = 200;

const SQL_ID_CHUNK_SIZE = 50;

export type ListUserAvatarsByIdsInput = { userIds: string[] };

export type UserAvatar = { userId: string; image: string };

export type ListUserAvatarsByIdsResult =
  | { ok: true; avatars: UserAvatar[] }
  | { ok: false; code: "invalid_user_ids" | "too_many_user_ids" | "internal_error" };

export async function listUserAvatarsByIds(
  db: D1Database,
  input: ListUserAvatarsByIdsInput,
): Promise<ListUserAvatarsByIdsResult> {
  const requested: unknown = input?.userIds;
  if (!Array.isArray(requested) || !requested.every((id) => typeof id === "string")) {
    return { ok: false, code: "invalid_user_ids" };
  }
  const userIds = [...new Set<string>(requested)];
  if (userIds.length > MAX_AVATAR_USER_IDS) {
    return { ok: false, code: "too_many_user_ids" };
  }

  try {
    const avatars: UserAvatar[] = [];
    for (let offset = 0; offset < userIds.length; offset += SQL_ID_CHUNK_SIZE) {
      const chunk = userIds.slice(offset, offset + SQL_ID_CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const { results } = await db
        .prepare(`SELECT id, image FROM "user" WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .all<{ id: string; image: string | null }>();
      for (const row of results) {
        const image = sanitizeAvatarUrl(row.image);
        if (image) avatars.push({ userId: row.id, image });
      }
    }
    return { ok: true, avatars };
  } catch (error) {
    console.error("User avatar lookup failed", error);
    return { ok: false, code: "internal_error" };
  }
}
