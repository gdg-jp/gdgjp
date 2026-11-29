import { PageHeader, Stack } from "@gdgjp/design-system";
import { Suspense } from "react";
import { Await } from "react-router";
import { FolderBar } from "~/features/folders/components/folder-bar";
import { GalleryGrid, GalleryGridSkeleton } from "~/features/images/components/gallery-grid";
import { UploadForm } from "~/features/images/components/upload-form";
import { loadGallery } from "~/features/images/gallery-page.server";
import { PageShell } from "~/layouts/page-shell";
import type { Route } from "./+types/gallery";

export function meta() {
  return [{ title: "GDG Japan Image" }];
}

export function loader({ context, request }: Route.LoaderArgs) {
  return loadGallery(context.cloudflare.env, request);
}

export default function GalleryPage({ loaderData }: Route.ComponentProps) {
  const { user, chapters, folders, selection, showChapterBadge, firstPage } = loaderData;
  const uploadFolderId = typeof selection === "number" ? selection : null;
  const folder = selection === "all" ? null : String(selection);

  return (
    <PageShell user={user} size="lg">
      <Stack className="gap-6">
        <PageHeader
          title="Chapter image library"
          description={
            <>
              Upload images and share <code>img.gdgs.jp/&lt;id&gt;</code> links. Anyone with the
              link can view; members of an image's chapter can manage it and organize it into
              folders.
            </>
          }
        />
        <FolderBar folders={folders} selected={selection} chapters={chapters} />
        <UploadForm folderId={uploadFolderId} />
        <Suspense fallback={<GalleryGridSkeleton />}>
          <Await
            resolve={firstPage}
            errorElement={
              <div className="rounded-md border border-danger/40 p-6 text-sm text-danger">
                Images could not be loaded. Refresh the page to try again.
              </div>
            }
          >
            {(resolvedPage) => (
              <GalleryGrid
                key={folder ?? "all"}
                firstPage={resolvedPage}
                folder={folder}
                showChapterBadge={showChapterBadge}
              />
            )}
          </Await>
        </Suspense>
      </Stack>
    </PageShell>
  );
}
