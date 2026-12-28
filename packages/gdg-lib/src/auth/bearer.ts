import { CHAPTERS_CLAIM, CLIENT_CLAIM, IS_ADMIN_CLAIM } from "./claims";
import type { AuthUser, ChapterRole, UserChapter } from "./index";

const ACCOUNTS_TIMEOUT_MS = 10_000;

export type BearerClient = { id: string; firstParty: boolean };

export type BearerIdentity = {
  user: AuthUser;
  chapters: UserChapter[];
  client: BearerClient | null;
};

export async function getBearerIdentity(
  request: Request,
  accountsUrl: string,
): Promise<BearerIdentity | null> {
  const response = await fetchWithBearer(request, accountsUrl, "/api/auth/oauth2/userinfo");
  if (!response) return null;
  const value = (await response.json()) as Record<string, unknown>;
  if (typeof value.sub !== "string" || !value.sub) return null;

  const chapters = Array.isArray(value[CHAPTERS_CLAIM])
    ? value[CHAPTERS_CLAIM].flatMap((entry) => {
        const chapter = parseChapter(entry);
        return chapter ? [chapter] : [];
      })
    : [];

  return {
    user: {
      id: value.sub,
      email: typeof value.email === "string" ? value.email : "",
      name: typeof value.name === "string" ? value.name : "",
      image: typeof value.picture === "string" ? value.picture : null,
      isAdmin: value[IS_ADMIN_CLAIM] === true,
    },
    chapters,
    client: parseClient(value[CLIENT_CLAIM]),
  };
}

async function fetchWithBearer(
  request: Request,
  accountsUrl: string,
  path: string,
): Promise<Response | null> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  let response: Response;
  try {
    response = await fetch(new URL(path, accountsUrl), {
      headers: { authorization },
      signal: AbortSignal.timeout(ACCOUNTS_TIMEOUT_MS),
    });
  } catch (error) {
    console.error(`Accounts ${path} request failed`, error);
    throw accountsUnavailable();
  }
  if (response.status >= 500 || response.status === 429) {
    console.error(`Accounts ${path} returned ${response.status}`);
    throw accountsUnavailable();
  }
  return response.ok ? response : null;
}

function accountsUnavailable(): Response {
  return Response.json(
    { error: "accounts_unavailable" },
    { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } },
  );
}

function parseClient(value: unknown): BearerClient | null {
  if (!value) return null;
  const client = value as Record<string, unknown>;
  if (typeof client.id !== "string" || !client.id) return null;
  if (typeof client.first_party !== "boolean") return null;
  return { id: client.id, firstParty: client.first_party };
}

export async function getCliIdentity(
  request: Request,
  accountsUrl: string,
): Promise<BearerIdentity | null> {
  const response = await fetchWithBearer(request, accountsUrl, "/api/cli/v1/identity");
  if (!response) return null;

  const value = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!value || typeof value !== "object") return null;

  const user = parseStrictUser(value.user);
  if (!user) return null;

  if (!Array.isArray(value.chapters)) return null;
  const chapters: UserChapter[] = [];
  for (const entry of value.chapters) {
    const chapter = parseChapter(entry);
    if (!chapter) return null;
    chapters.push(chapter);
  }

  return { user, chapters, client: { id: "gdg-cli", firstParty: true } };
}

function parseChapter(entry: unknown): UserChapter | null {
  if (!entry || typeof entry !== "object") return null;
  const chapter = entry as Record<string, unknown>;
  return typeof chapter.chapterId === "number" &&
    typeof chapter.chapterSlug === "string" &&
    isChapterRole(chapter.role)
    ? { chapterId: chapter.chapterId, chapterSlug: chapter.chapterSlug, role: chapter.role }
    : null;
}

function isChapterRole(value: unknown): value is ChapterRole {
  return value === "organizer" || value === "member";
}

function parseStrictUser(value: unknown): AuthUser | null {
  if (!value || typeof value !== "object") return null;
  const user = value as Record<string, unknown>;
  if (typeof user.id !== "string" || !user.id) return null;
  if (typeof user.email !== "string") return null;
  if (typeof user.name !== "string") return null;
  if (typeof user.image !== "string" && user.image !== null) return null;
  if (typeof user.isAdmin !== "boolean") return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    isAdmin: user.isAdmin,
  };
}
