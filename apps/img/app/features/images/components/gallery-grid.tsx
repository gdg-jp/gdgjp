import { Badge, Button, Card, EmptyState, Skeleton } from "@gdgjp/design-system";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";

export type GalleryItem = {
  id: string;
  thumbUrl: string;
  filename: string | null;
  chapterSlug: string | null;
};

export type GalleryPage = {
  items: GalleryItem[];
  nextCursor: string | null;
};

type LoadState = "idle" | "loading" | "error";

function pageUrl(folder: string | null, cursor: string): string {
  const params = new URLSearchParams({ cursor });
  if (folder !== null) params.set("folder", folder);
  return `/api/images?${params}`;
}

function isGalleryPage(value: unknown): value is GalleryPage {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Partial<GalleryPage>;
  return (
    Array.isArray(page.items) && (page.nextCursor === null || typeof page.nextCursor === "string")
  );
}

export function GalleryGrid({
  firstPage,
  folder,
  showChapterBadge = false,
}: {
  firstPage: GalleryPage;
  folder: string | null;
  showChapterBadge?: boolean;
}) {
  const [items, setItems] = useState(firstPage.items);
  const [nextCursor, setNextCursor] = useState(firstPage.nextCursor);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const inFlight = useRef<AbortController | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (nextCursor === null || inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setLoadState("loading");
    try {
      const res = await fetch(pageUrl(folder, nextCursor), {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      const body: unknown = res.ok ? await res.json() : null;
      if (!isGalleryPage(body)) throw new Error(`gallery page failed: ${res.status}`);
      setItems((current) => {
        const seen = new Set(current.map((it) => it.id));
        return [...current, ...body.items.filter((it) => !seen.has(it.id))];
      });
      setNextCursor(body.nextCursor);
      setLoadState("idle");
    } catch {
      if (!controller.signal.aborted) setLoadState("error");
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
    }
  }, [folder, nextCursor]);

  useEffect(() => () => inFlight.current?.abort(), []);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || nextCursor === null || loadState !== "idle") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore, nextCursor, loadState]);

  if (items.length === 0) {
    return <EmptyState title="No images here yet." />;
  }
  return (
    <div className="flex flex-col gap-4">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {items.map((it) => (
          <li key={it.id}>
            <Link
              to={`/i/${it.id}`}
              viewTransition
              className="group relative block overflow-hidden rounded-lg bg-surface text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="aspect-square overflow-hidden">
                <img
                  src={it.thumbUrl}
                  alt={it.filename ?? it.id}
                  loading="lazy"
                  className="size-full object-cover"
                />
              </div>
              {showChapterBadge && it.chapterSlug ? (
                <Badge className="absolute top-2 right-2 max-w-[calc(100%-1rem)] truncate">
                  {it.chapterSlug}
                </Badge>
              ) : null}
              <div className="truncate px-2 py-1 text-xs text-muted">{it.id}</div>
            </Link>
          </li>
        ))}
      </ul>
      {nextCursor !== null ? (
        <div ref={sentinelRef} className="flex flex-col items-center gap-2">
          {loadState === "error" ? (
            <p className="text-sm text-danger" role="alert">
              More images could not be loaded.
            </p>
          ) : null}
          <Button
            variant="secondary"
            onClick={() => void loadMore()}
            disabled={loadState === "loading"}
            aria-busy={loadState === "loading"}
          >
            {loadState === "loading"
              ? "Loading…"
              : loadState === "error"
                ? "Try again"
                : "Load more"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function GalleryGridSkeleton() {
  const skeletonIds = ["one", "two", "three", "four", "five", "six", "seven", "eight"];

  return (
    <div
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4"
      aria-label="Loading images"
      aria-busy="true"
    >
      <output className="sr-only">Loading images</output>
      {skeletonIds.map((id) => (
        <Card key={id} className="overflow-hidden p-0" aria-hidden="true">
          <Skeleton className="aspect-square h-auto w-full" />
          <div className="px-2 py-2">
            <Skeleton className="h-3 w-2/3" />
          </div>
        </Card>
      ))}
    </div>
  );
}
