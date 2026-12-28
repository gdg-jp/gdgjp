import {
  type AuthUser,
  type DirectoryChapter,
  type DirectoryEmailMatch,
  type DirectoryMember,
  type DirectoryService,
  type ListDirectoryMembersInput,
  type ListDirectoryMembersResult,
  fetchChapterDirectory,
  findAccountsSubject,
} from "@gdgjp/gdg-lib";
import { normalizeEmail } from "~/features/google/email";
import { sanitizeAvatarUrl } from "./directory";

const SQL_EMAIL_CHUNK_SIZE = 50;
const RPC_EMAIL_CHUNK_SIZE = 200;

export class DirectoryError extends Error {
  constructor(
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "DirectoryError";
  }
}

function directoryService(env: Env): DirectoryService {
  return env.ACCOUNTS_DIRECTORY as unknown as DirectoryService;
}

async function requireAccountsSubject(env: Env, localUserId: string): Promise<string> {
  const subject = await findAccountsSubject(env.DB, localUserId);
  if (!subject) {
    throw new DirectoryError("forbidden", "GDG Accounts のユーザー ID を特定できません");
  }
  return subject;
}

export async function fetchChaptersDirectory(env: Env): Promise<DirectoryChapter[]> {
  try {
    return await fetchChapterDirectory(env);
  } catch (error) {
    throw new DirectoryError(
      "chapters_fetch_failed",
      `チャプター一覧の取得に失敗しました (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

export async function fetchChapterMembers(
  env: Env,
  localUserId: string,
  input: Omit<ListDirectoryMembersInput, "actorSub">,
): Promise<DirectoryMember[]> {
  const actorSub = await requireAccountsSubject(env, localUserId);
  let result: ListDirectoryMembersResult;
  try {
    result = await directoryService(env).listChapterMembers({ ...input, actorSub });
  } catch (error) {
    throw new DirectoryError(
      "binding_error",
      error instanceof Error ? error.message : String(error),
    );
  }

  if (!result.ok) throw new DirectoryError(result.code);
  return result.members;
}

type LocalUserAvatarRow = {
  email: string;
  image: string | null;
};

function deduplicateNormalizedEmails(emails: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const raw of emails) {
    const normalized = normalizeEmail(raw);
    if (normalized.length > 0) {
      unique.add(normalized);
    }
  }
  return [...unique];
}

async function findUsersInChunks(
  env: Env,
  localUserId: string,
  uniqueEmails: readonly string[],
): Promise<(DirectoryEmailMatch[] | null)[]> {
  let actorSub: string;
  try {
    actorSub = await requireAccountsSubject(env, localUserId);
  } catch {
    return [null];
  }

  const chunks: (DirectoryEmailMatch[] | null)[] = [];
  for (let offset = 0; offset < uniqueEmails.length; offset += RPC_EMAIL_CHUNK_SIZE) {
    const emails = uniqueEmails.slice(offset, offset + RPC_EMAIL_CHUNK_SIZE);
    try {
      const result = await directoryService(env).findUsersByEmail({ actorSub, emails });
      chunks.push(result.ok ? result.users : null);
    } catch {
      chunks.push(null);
    }
  }
  return chunks;
}

export async function fetchUserAvatarsByEmails(
  env: Env,
  localUserId: string,
  emails: readonly string[],
): Promise<Map<string, string>> {
  const uniqueEmails = deduplicateNormalizedEmails(emails);
  if (uniqueEmails.length === 0) return new Map();

  const avatars = new Map<string, string>();
  for (const users of await findUsersInChunks(env, localUserId, uniqueEmails)) {
    for (const { emailNormalized, image } of users ?? []) {
      const safeUrl = sanitizeAvatarUrl(image);
      if (safeUrl) avatars.set(emailNormalized, safeUrl);
    }
  }
  return avatars;
}

export async function fetchRegisteredEmails(
  env: Env,
  localUserId: string,
  emails: readonly string[],
): Promise<Set<string> | null> {
  const uniqueEmails = deduplicateNormalizedEmails(emails);
  if (uniqueEmails.length === 0) return new Set();

  const registered = new Set<string>();
  for (const users of await findUsersInChunks(env, localUserId, uniqueEmails)) {
    if (!users) return null;
    for (const { emailNormalized } of users) registered.add(emailNormalized);
  }
  return registered;
}

/**
 * `apps/meet` ローカル D1 の `"user"` テーブルからプロフィール画像 URL を取得する（フォールバック用）。
 * SQLite / D1 のバインド変数上限（100）を避けるため 50 件ずつ分割して照会する。
 */
export async function listLocalUserAvatarsByEmails(
  db: D1Database,
  emails: readonly string[],
): Promise<Map<string, string>> {
  const uniqueEmails = deduplicateNormalizedEmails(emails);
  if (uniqueEmails.length === 0) return new Map();

  const uniqueSet = new Set(uniqueEmails);
  const avatars = new Map<string, string>();

  try {
    for (let offset = 0; offset < uniqueEmails.length; offset += SQL_EMAIL_CHUNK_SIZE) {
      const chunk = uniqueEmails.slice(offset, offset + SQL_EMAIL_CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const result = await db
        .prepare(
          `SELECT email, image
           FROM "user"
           WHERE image IS NOT NULL
             AND TRIM(image) != ''
             AND (
               CASE
                 WHEN instr(TRIM(email), '@') > 1
                   AND LOWER(substr(TRIM(email), instr(TRIM(email), '@') + 1)) IN ('gmail.com', 'googlemail.com')
                 THEN LOWER(replace(substr(TRIM(email), 1, instr(TRIM(email), '@') - 1), '.', '') || substr(TRIM(email), instr(TRIM(email), '@')))
                 ELSE LOWER(TRIM(email))
               END
             ) IN (${placeholders})
           ORDER BY updated_at DESC, id ASC`,
        )
        .bind(...chunk)
        .all<LocalUserAvatarRow>();

      for (const row of result.results ?? []) {
        const normalized = normalizeEmail(row.email);
        if (!uniqueSet.has(normalized) || avatars.has(normalized)) continue;
        const safeUrl = sanitizeAvatarUrl(row.image);
        if (safeUrl) {
          avatars.set(normalized, safeUrl);
        }
      }
    }
  } catch {
    return new Map();
  }

  return avatars;
}

export async function resolveInviteeAvatars(
  env: Env,
  user: Pick<AuthUser, "id" | "email" | "image">,
  invitees: readonly { emailNormalized: string }[],
): Promise<Map<string, string>> {
  const uniqueEmails = deduplicateNormalizedEmails(invitees.map((inv) => inv.emailNormalized));
  if (uniqueEmails.length === 0) return new Map();

  const uniqueSet = new Set(uniqueEmails);
  const [accountsAvatars, localAvatars] = await Promise.all([
    fetchUserAvatarsByEmails(env, user.id, uniqueEmails),
    listLocalUserAvatarsByEmails(env.DB, uniqueEmails),
  ]);

  const resolved = new Map<string, string>(localAvatars);

  const viewerEmailNormalized = normalizeEmail(user.email);
  const viewerAvatar = sanitizeAvatarUrl(user.image);
  if (viewerAvatar && uniqueSet.has(viewerEmailNormalized)) {
    resolved.set(viewerEmailNormalized, viewerAvatar);
  }

  for (const [emailNormalized, image] of accountsAvatars) {
    resolved.set(emailNormalized, image);
  }

  return resolved;
}
