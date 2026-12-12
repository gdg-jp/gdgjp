import { type AuthUser, ClaimsUnavailableError } from "@gdgjp/gdg-lib";
import { redirect } from "react-router";
import { getAuth } from "~/features/auth/auth.server";
import {
  type UserChapter,
  type UserChapters,
  fetchChaptersForUser,
} from "~/features/auth/chapter.server";
import { canOperateTranslator } from "~/features/auth/permissions";

export function buildSignInRedirect(request: Request): Response {
  const url = new URL(request.url);
  const target = `${url.pathname}${url.search}`;
  return redirect(`/signin?return_to=${encodeURIComponent(target)}`);
}

export async function requireUser(env: Env, request: Request): Promise<AuthUser> {
  try {
    return await getAuth(env).requireUser(request);
  } catch (error) {
    if (error instanceof Response && error.status === 401) throw buildSignInRedirect(request);
    throw error;
  }
}

export async function requireOperatorPageAccess(
  env: Env,
  request: Request,
): Promise<{
  user: AuthUser;
  chapter: UserChapter;
  chapters: UserChapter[];
  canOperate: boolean;
}> {
  const user = await requireUser(env, request);
  let resolved: UserChapters;
  try {
    resolved = await fetchChaptersForUser(env, request);
  } catch (error) {
    if (error instanceof ClaimsUnavailableError) throw buildSignInRedirect(request);
    throw error;
  }
  if (!resolved.primary) throw redirect("/no-chapter");
  return {
    user,
    chapter: resolved.primary,
    chapters: resolved.all,
    canOperate: canOperateTranslator(user, resolved.all),
  };
}

export async function requireOperatorApiAccess(
  env: Env,
  request: Request,
): Promise<{
  user: AuthUser;
  chapters: UserChapter[];
}> {
  let user: AuthUser | null;
  try {
    user = await getAuth(env).getSessionUser(request);
  } catch (error) {
    if (error instanceof Response) throw error;
    throw Response.json({ error: "認証基盤に接続できません。" }, { status: 503 });
  }
  if (!user) {
    throw Response.json({ error: "認証が必要です。" }, { status: 401 });
  }
  let resolved: UserChapters;
  try {
    resolved = await fetchChaptersForUser(env, request);
  } catch (error) {
    if (error instanceof ClaimsUnavailableError) {
      throw Response.json({ error: "認証セッションを再確認してください。" }, { status: 401 });
    }
    if (error instanceof Response) throw error;
    throw Response.json({ error: "権限情報を取得できませんでした。" }, { status: 503 });
  }
  if (!canOperateTranslator(user, resolved.all)) {
    throw Response.json({ error: "この操作にはオーガナイザー権限が必要です。" }, { status: 403 });
  }
  return { user, chapters: resolved.all };
}
