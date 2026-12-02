import { IconButton, Icons, cn } from "@gdgjp/design-system";

export function SelectionSheet({
  count,
  downloading,
  error,
  onDownload,
  onClear,
}: {
  count: number;
  downloading: boolean;
  error: string | null;
  onDownload: () => void;
  onClear: () => void;
}) {
  const open = count > 0;
  return (
    <section
      aria-label="Selected images"
      inert={!open}
      className={cn(
        "fixed inset-x-0 bottom-0 z-50 mx-auto w-full rounded-t-2xl bg-surface text-foreground shadow-[0_-10px_26px_-16px_rgb(30_30_30/38%)] sm:bottom-4 sm:max-w-sm sm:rounded-2xl sm:shadow-lg",
        "px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]",
        "transition-[translate,opacity] duration-[280ms] ease-drawer motion-reduce:translate-y-0 motion-reduce:duration-100",
        open ? "translate-y-0 opacity-100" : "translate-y-[calc(100%+2rem)] opacity-0",
      )}
    >
      <div
        className="mx-auto mb-2 h-1 w-12 rounded-full bg-muted/55 [corner-shape:round] sm:hidden"
        aria-hidden="true"
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium" aria-live="polite">
          {count} selected
        </p>
        <IconButton variant="ghost" size="sm" aria-label="Clear selection" onClick={onClear}>
          <Icons name="X" size={18} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="mt-1 flex">
        <button
          type="button"
          onClick={onDownload}
          disabled={downloading || !open}
          aria-busy={downloading}
          className="flex min-w-20 flex-col items-center gap-1 rounded-md px-3 py-2 text-xs font-medium text-foreground transition-[background-color,opacity] duration-[120ms] hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-background disabled:opacity-60"
        >
          <Icons name="Download" size={24} aria-hidden="true" />
          {downloading ? "Downloading…" : "Download"}
        </button>
      </div>
      {error ? (
        <p className="mt-1 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
