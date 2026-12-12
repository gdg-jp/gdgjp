import type { AuthUser, UserChapter } from "@gdgjp/gdg-lib";

export function hasAnyChapter(chapters: readonly UserChapter[]): boolean {
  return chapters.length > 0;
}

export function canOperateTranslator(
  user: Pick<AuthUser, "isAdmin">,
  chapters: readonly UserChapter[],
): boolean {
  if (user.isAdmin) return true;
  return chapters.some((chapter) => chapter.role === "organizer");
}
