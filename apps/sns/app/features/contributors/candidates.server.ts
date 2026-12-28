import {
  type DirectoryService,
  type SearchDirectoryUsersResult,
  findAccountsSubject,
  isSuperAdmin,
} from "@gdgjp/gdg-lib";
import { requireSnsAccess } from "~/features/auth/access.server";
import { canAdministerContributors } from "~/features/contributors/contributor-policy";
import type { ContributorCandidateSearch } from "~/features/contributors/contributor.types";

function candidateResponse(search: ContributorCandidateSearch, status = 200): Response {
  return Response.json(search, { status });
}

export async function searchContributorCandidates(request: Request, env: Env) {
  const access = await requireSnsAccess(env, request);
  if (
    !canAdministerContributors({
      role: access.chapter.role,
      isSuperAdmin: isSuperAdmin(access.user),
    })
  )
    throw new Response("Forbidden", { status: 403 });

  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 120) ?? "";
  if (!query) return candidateResponse({ candidates: [], error: null });

  const result = await searchAccountsUsers(env, access.user.id, query);
  if (!result.ok) {
    return result.code === "forbidden"
      ? candidateResponse({ candidates: [], error: "accounts_search_forbidden" }, 403)
      : candidateResponse({ candidates: [], error: "accounts_search_failed" }, 502);
  }
  const contributorRows = await env.DB.prepare(
    "SELECT user_email FROM sns_contributors WHERE chapter_id = ?",
  )
    .bind(access.chapter.chapterId)
    .all<{ user_email: string }>();
  const contributors = new Set(contributorRows.results.map((row) => row.user_email.toLowerCase()));

  return candidateResponse({
    candidates: result.users.filter((user) => !contributors.has(user.email.toLowerCase())),
    error: null,
  });
}

async function searchAccountsUsers(
  env: Env,
  localUserId: string,
  query: string,
): Promise<SearchDirectoryUsersResult> {
  const actorSub = await findAccountsSubject(env.DB, localUserId);
  if (!actorSub) return { ok: false, code: "forbidden" };
  const directory = env.ACCOUNTS_DIRECTORY as unknown as DirectoryService;
  try {
    const result = await directory.searchUsers({ actorSub, query });
    if (!result.ok) console.error("Accounts user search failed", result.code);
    return result;
  } catch (error) {
    console.error("Accounts user search failed", error);
    return { ok: false, code: "internal_error" };
  }
}
