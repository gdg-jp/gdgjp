import { Badge, Button, Card, EmptyState, Icons, Skeleton, cn } from "@gdgjp/design-system";
import { useEventListener } from "@gdgjp/gdg-lib/react";
import { useCallback, useRef, useState } from "react";
import { Link } from "react-router";
import { downloadImages } from "../download";
import { useLongPress } from "../long-press";
import { SelectionSheet } from "./selection-sheet";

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
  const inFlight = useRef(false);

  const loadMore = useCallback(async () => {
    if (nextCursor === null || inFlight.current) return;
    inFlight.current = true;
    setLoadState("loading");
    try {
      const res = await fetch(pageUrl(folder, nextCursor), {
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
      setLoadState("error");
    } finally {
      inFlight.current = false;
    }
  }, [folder, nextCursor]);

  const sentinelRef = useCallback(
    (sentinel: HTMLDivElement | null) => {
      if (!sentinel || nextCursor === null || loadState !== "idle") return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) void loadMore();
        },
        { rootMargin: "800px 0px" },
      );
      observer.observe(sentinel);
      return () => observer.disconnect();
    },
    [loadMore, nextCursor, loadState],
  );

  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const selecting = selected.size > 0;

  const toggle = useCallback((id: string) => {
    setDownloadError(null);
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const select = useCallback((id: string) => {
    setDownloadError(null);
    setSelected((current) => (current.has(id) ? current : new Set(current).add(id)));
  }, []);

  const clearSelection = useCallback(() => {
    setDownloadError(null);
    setSelected(new Set());
  }, []);

  const longPress = useLongPress(select);

  useEventListener("window", "keydown", (event) => {
    if (selecting && event.key === "Escape") clearSelection();
  });

  const downloadSelected = useCallback(async () => {
    const targets = items.filter((it) => selected.has(it.id));
    if (targets.length === 0) return;
    setDownloading(true);
    setDownloadError(null);
    const { failed } = await downloadImages(targets);
    setDownloading(false);
    if (failed === 0) {
      setSelected(new Set());
    } else {
      setDownloadError(
        failed === targets.length
          ? "The images could not be downloaded."
          : `${failed} of ${targets.length} images could not be downloaded.`,
      );
    }
  }, [items, selected]);

  if (items.length === 0) {
    return <EmptyState title="No images here yet." />;
  }
  return (
    <div className={cn("flex flex-col gap-4", selecting && "pb-40")}>
      <ul className="-mx-4 grid grid-cols-2 gap-0.5 sm:mx-0 sm:grid-cols-3 sm:gap-3 md:grid-cols-4">
        {items.map((it) => {
          const isSelected = selected.has(it.id);
          const press = longPress(it.id);
          return (
            <li key={it.id}>
              <div
                className={cn(
                  "group relative overflow-hidden bg-surface transition-[scale,border-radius] duration-200 ease-out motion-reduce:transition-none sm:rounded-lg sm:shadow-sm",
                  isSelected && "scale-[0.88] rounded-xl sm:scale-[0.92]",
                )}
              >
                <Link
                  to={`/i/${it.id}`}
                  viewTransition
                  draggable={false}
                  aria-label={
                    selecting ? `${isSelected ? "Deselect" : "Select"} ${it.id}` : undefined
                  }
                  onPointerDown={press.onPointerDown}
                  onPointerMove={press.onPointerMove}
                  onPointerUp={press.onPointerUp}
                  onPointerCancel={press.onPointerCancel}
                  onPointerLeave={press.onPointerLeave}
                  onContextMenu={press.onContextMenu}
                  onClick={(event) => {
                    if (press.consumeLongPress()) {
                      event.preventDefault();
                      return;
                    }
                    if (selecting) {
                      event.preventDefault();
                      toggle(it.id);
                    }
                  }}
                  className="block select-none text-foreground [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <div className="relative aspect-square overflow-hidden">
                    <img
                      src={it.thumbUrl}
                      alt={it.filename ?? it.id}
                      loading="lazy"
                      draggable={false}
                      className="size-full object-cover"
                    />
                    <span className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-sm bg-[var(--gdg-overlay)] px-1.5 py-0.5 font-mono text-[11px] leading-4 text-primary-foreground sm:hidden">
                      {it.id}
                    </span>
                  </div>
                  {showChapterBadge && it.chapterSlug ? (
                    <Badge className="absolute top-2 right-2 max-w-[calc(100%-3rem)] truncate">
                      {it.chapterSlug}
                    </Badge>
                  ) : null}
                  <div className="hidden truncate px-2 py-1 text-xs text-muted sm:block">
                    {it.id}
                  </div>
                </Link>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`Select ${it.id}`}
                  onClick={() => toggle(it.id)}
                  className={cn(
                    "absolute top-2 left-2 grid size-6 place-items-center rounded-full border-2 [corner-shape:round] transition-[opacity,background-color,border-color,scale] duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected
                      ? "border-primary-foreground bg-primary text-primary-foreground"
                      : "border-primary-foreground bg-[var(--gdg-overlay)] text-transparent",
                    selecting
                      ? "opacity-100"
                      : "pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100",
                  )}
                >
                  <Icons name="Check" size={14} strokeWidth={3} aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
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
      <SelectionSheet
        count={selected.size}
        downloading={downloading}
        error={downloadError}
        onDownload={() => void downloadSelected()}
        onClear={clearSelection}
      />
    </div>
  );
}

export function GalleryGridSkeleton() {
  const skeletonIds = ["one", "two", "three", "four", "five", "six", "seven", "eight"];

  return (
    <div
      className="-mx-4 grid grid-cols-2 gap-0.5 sm:mx-0 sm:grid-cols-3 sm:gap-3 md:grid-cols-4"
      aria-label="Loading images"
      aria-busy="true"
    >
      <output className="sr-only">Loading images</output>
      {skeletonIds.map((id) => (
        <Card
          key={id}
          className="overflow-hidden rounded-none p-0 shadow-none sm:rounded-lg sm:shadow-sm"
          aria-hidden="true"
        >
          <Skeleton className="aspect-square h-auto w-full rounded-none" />
          <div className="hidden px-2 py-2 sm:block">
            <Skeleton className="h-3 w-2/3" />
          </div>
        </Card>
      ))}
    </div>
  );
}
