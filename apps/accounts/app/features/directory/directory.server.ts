import type {
  ChapterRole,
  DirectoryEmailMatch,
  DirectoryMember,
  DirectorySearchHit,
  FindUsersByEmailInput,
  FindUsersByEmailResult,
  ListDirectoryMembersInput,
  ListDirectoryMembersResult,
  SearchDirectoryUsersInput,
  SearchDirectoryUsersResult,
} from "@gdgjp/gdg-lib";

export const MAX_DIRECTORY_CHAPTER_IDS = 50;
export const MAX_DIRECTORY_EMAILS = 200;
export const MAX_DIRECTORY_QUERY_LENGTH = 120;

const SEARCH_LIMIT = 12;
const SQL_EMAIL_CHUNK_SIZE = 50;
const MAX_AVATAR_URL_LENGTH = 2048;
const CHAPTER_ROLES: readonly ChapterRole[] = ["organizer", "member"];

export async function listDirectoryMembers(
  db: D1Database,
  input: ListDirectoryMembersInput,
): Promise<ListDirectoryMembersResult> {
  return reportingInternalErrors("listChapterMembers", async () => {
    const actorSub = parseActorSub(input?.actorSub);
    if (!actorSub || !(await hasActiveMembership(db, actorSub))) {
      return { ok: false, code: "forbidden" };
    }
    const { chapterIds, roles = CHAPTER_ROLES } = input;
    if (!Array.isArray(chapterIds) || !chapterIds.every(isChapterId)) {
      return { ok: false, code: "invalid_chapter_ids" };
    }
    const uniqueChapterIds = [...new Set(chapterIds)];
    if (uniqueChapterIds.length > MAX_DIRECTORY_CHAPTER_IDS) {
      return { ok: false, code: "too_many_chapters" };
    }
    if (!Array.isArray(roles) || roles.length === 0 || !roles.every(isChapterRole)) {
      return { ok: false, code: "invalid_roles" };
    }
    if (uniqueChapterIds.length === 0) return { ok: true, members: [] };

    const uniqueRoles = [...new Set(roles)];
    const { results } = await db
      .prepare(
        `SELECT
           u.id AS userId,
           u.name AS name,
           u.email AS email,
           c.id AS chapterId,
           c.slug AS chapterSlug,
           c.name AS chapterName,
           m.role AS role
         FROM memberships m
         JOIN "user" u ON u.id = m.user_id
         JOIN chapters c ON c.id = m.chapter_id
         WHERE m.status = 'active'
           AND m.chapter_id IN (${placeholders(uniqueChapterIds)})
           AND m.role IN (${placeholders(uniqueRoles)})
         ORDER BY
           c.id ASC,
           CASE m.role WHEN 'organizer' THEN 0 ELSE 1 END,
           u.name ASC`,
      )
      .bind(...uniqueChapterIds, ...uniqueRoles)
      .all<DirectoryMember>();
    return { ok: true, members: results.map((row) => ({ ...row })) };
  });
}

export async function findDirectoryUsersByEmail(
  db: D1Database,
  input: FindUsersByEmailInput,
): Promise<FindUsersByEmailResult> {
  return reportingInternalErrors("findUsersByEmail", async () => {
    const actorSub = parseActorSub(input?.actorSub);
    if (!actorSub || !(await userExists(db, actorSub))) return { ok: false, code: "forbidden" };
    const { emails } = input;
    if (!Array.isArray(emails) || !emails.every((email) => typeof email === "string")) {
      return { ok: false, code: "invalid_emails" };
    }
    const requested = new Set(emails.map(normalizeEmail).filter(Boolean));
    if (requested.size > MAX_DIRECTORY_EMAILS) return { ok: false, code: "too_many_emails" };

    const pending = [...requested];
    const matches = new Map<string, DirectoryEmailMatch>();
    for (let offset = 0; offset < pending.length; offset += SQL_EMAIL_CHUNK_SIZE) {
      const chunk = pending.slice(offset, offset + SQL_EMAIL_CHUNK_SIZE);
      const { results } = await db
        .prepare(
          `SELECT email, image
           FROM "user"
           WHERE (${SQL_NORMALIZED_USER_EMAIL}) IN (${placeholders(chunk)})
           ORDER BY updated_at DESC, id ASC`,
        )
        .bind(...chunk)
        .all<{ email: string; image: string | null }>();
      for (const row of results) {
        const emailNormalized = normalizeEmail(row.email);
        if (!requested.has(emailNormalized) || matches.get(emailNormalized)?.image) continue;
        matches.set(emailNormalized, { emailNormalized, image: sanitizeAvatarUrl(row.image) });
      }
    }
    return { ok: true, users: [...matches.values()] };
  });
}

export async function searchDirectoryUsers(
  db: D1Database,
  input: SearchDirectoryUsersInput,
): Promise<SearchDirectoryUsersResult> {
  return reportingInternalErrors("searchUsers", async () => {
    const actorSub = parseActorSub(input?.actorSub);
    if (!actorSub || !(await isOrganizerOrAdmin(db, actorSub))) {
      return { ok: false, code: "forbidden" };
    }
    if (typeof input.query !== "string") return { ok: false, code: "invalid_query" };
    const query = input.query.trim();
    if (query.length > MAX_DIRECTORY_QUERY_LENGTH) return { ok: false, code: "invalid_query" };
    if (!query) return { ok: true, users: [] };

    const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
    const { results } = await db
      .prepare(
        `SELECT name, email, image
         FROM "user"
         WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\'
         ORDER BY name COLLATE NOCASE, email COLLATE NOCASE
         LIMIT ${SEARCH_LIMIT}`,
      )
      .bind(pattern, pattern)
      .all<DirectorySearchHit>();
    return {
      ok: true,
      users: results.map((row) => ({ ...row, image: sanitizeAvatarUrl(row.image) })),
    };
  });
}

async function reportingInternalErrors<Result>(
  method: string,
  run: () => Promise<Result>,
): Promise<Result | { ok: false; code: "internal_error" }> {
  try {
    return await run();
  } catch (error) {
    console.error(`DirectoryService.${method} failed`, error);
    return { ok: false, code: "internal_error" };
  }
}

function parseActorSub(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

function isChapterId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isChapterRole(value: unknown): value is ChapterRole {
  return CHAPTER_ROLES.includes(value as ChapterRole);
}

function placeholders(values: readonly unknown[]): string {
  return values.map(() => "?").join(", ");
}

async function hasActiveMembership(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM memberships WHERE user_id = ? AND status = 'active' LIMIT 1")
    .bind(userId)
    .first();
  return row !== null;
}

async function userExists(db: D1Database, userId: string): Promise<boolean> {
  const row = await db.prepare('SELECT 1 FROM "user" WHERE id = ? LIMIT 1').bind(userId).first();
  return row !== null;
}

async function isOrganizerOrAdmin(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM "user" u
       WHERE u.id = ?
         AND (
           u.is_admin = 1
           OR EXISTS (
             SELECT 1 FROM memberships m
             WHERE m.user_id = u.id AND m.status = 'active' AND m.role = 'organizer'
           )
         )
       LIMIT 1`,
    )
    .bind(userId)
    .first();
  return row !== null;
}

function normalizeEmail(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || trimmed.indexOf("@", atIndex + 1) !== -1) return trimmed;
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  return domain === "gmail.com" || domain === "googlemail.com"
    ? `${local.replaceAll(".", "")}@${domain}`
    : trimmed;
}

const SQL_NORMALIZED_USER_EMAIL = `
  CASE
    WHEN instr(TRIM(email), '@') > 1
      AND LOWER(substr(TRIM(email), instr(TRIM(email), '@') + 1)) IN ('gmail.com', 'googlemail.com')
    THEN LOWER(replace(substr(TRIM(email), 1, instr(TRIM(email), '@') - 1), '.', '') || substr(TRIM(email), instr(TRIM(email), '@')))
    ELSE LOWER(TRIM(email))
  END
`;

function sanitizeAvatarUrl(raw: string | null): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || trimmed.length > MAX_AVATAR_URL_LENGTH) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}
