import { requireUserWithChapter } from "~/features/auth/auth-redirect.server";
import type { FolderSelection } from "~/features/folders/components/folder-bar";
import { listFoldersForActor } from "~/features/folders/service.server";
import type { GalleryPage } from "~/features/images/components/gallery-grid";
import { deliveryUrl } from "~/features/images/img-url";
import { listImagesForActor } from "~/features/images/queries.server";
import { type ImageActor, type ImageServiceResult, ok } from "~/features/images/result";

const GALLERY_PAGE_SIZE = 60;
const NO_STORE = { "Cache-Control": "no-store" };

function parseFolderSelection(raw: string | null): FolderSelection {
  if (raw === "unfiled") return "unfiled";
  if (raw === null) return "all";
  const value = Number(raw);
  return Number.isInteger(value) ? value : "all";
}

function folderIdFor(selection: FolderSelection): number | null | undefined {
  return selection === "all" ? undefined : selection === "unfiled" ? null : selection;
}

async function loadGalleryPage(
  env: Env,
  actor: ImageActor,
  selection: FolderSelection,
  cursor: string | null,
): Promise<ImageServiceResult<GalleryPage>> {
  const chapterSlugById = new Map(actor.chapters.map((c) => [c.chapterId, c.chapterSlug]));
  const result = await listImagesForActor(env, actor, {
    folderId: folderIdFor(selection),
    limit: GALLERY_PAGE_SIZE,
    cursor,
  });
  if (!result.ok) return result;
  return ok({
    items: result.value.images.map((r) => ({
      id: r.id,
      thumbUrl: `${deliveryUrl(r.id, { w: 400, fit: "cover" })}&v=${r.updatedAt}`,
      filename: r.filename,
      chapterSlug: chapterSlugById.get(r.chapterId) ?? null,
    })),
    nextCursor: result.value.nextCursor,
  });
}

export async function loadGallery(env: Env, request: Request) {
  const { user, chapters } = await requireUserWithChapter(env, request);
  const actor = { user, chapters };

  const url = new URL(request.url);
  const selection = parseFolderSelection(url.searchParams.get("folder"));

  const foldersResult = await listFoldersForActor(env, actor);
  const folders = foldersResult.ok ? foldersResult.value.folders : [];

  const firstPage = loadGalleryPage(env, actor, selection, null).then(
    (result): GalleryPage => (result.ok ? result.value : { items: [], nextCursor: null }),
  );
  return {
    user: { email: user.email, image: user.image, name: user.name },
    chapters,
    folders,
    selection,
    showChapterBadge: chapters.length > 1,
    firstPage,
  };
}

export async function loadGalleryPageResponse(env: Env, request: Request): Promise<Response> {
  const { user, chapters } = await requireUserWithChapter(env, request);
  const url = new URL(request.url);
  const result = await loadGalleryPage(
    env,
    { user, chapters },
    parseFolderSelection(url.searchParams.get("folder")),
    url.searchParams.get("cursor"),
  );
  if (!result.ok) {
    const status =
      result.error === "forbidden" ? 403 : result.error === "invalid_cursor" ? 400 : 404;
    return Response.json({ error: result.error }, { status, headers: NO_STORE });
  }
  return Response.json(result.value, { headers: NO_STORE });
}
