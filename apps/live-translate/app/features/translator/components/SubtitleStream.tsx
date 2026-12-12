import { EmptyState } from "@gdgjp/design-system";
import { useValueChange } from "@gdgjp/gdg-lib/react";
import { type CSSProperties, memo, useMemo, useRef } from "react";
import { resolveSubtitleView } from "~/features/subtitles/state";
import type {
  DisplayFilterMode,
  DisplaySettings,
  SubtitleEntry,
  SubtitleLayoutMode,
} from "~/features/subtitles/types";

export interface SubtitleStreamProps {
  entries: SubtitleEntry[];
  settings: DisplaySettings;
  isRunning: boolean;
}

const SubtitleRow = memo(function SubtitleRow({
  entry,
  filterMode,
  layoutMode,
}: {
  entry: SubtitleEntry;
  filterMode: DisplayFilterMode;
  layoutMode: SubtitleLayoutMode;
}) {
  const view = resolveSubtitleView(entry, filterMode);
  if (!view.showSource && !view.showTarget) {
    return null;
  }

  const stateClass = entry.isFinal ? "lt-subtitle-entry" : "lt-subtitle-entry lt-subtitle-interim";
  const twoCol = layoutMode === "two-column" && view.showSource && view.showTarget;

  return (
    <article
      className={twoCol ? `${stateClass} lt-subtitle-columns` : `${stateClass} space-y-2`}
      data-subtitle-id={entry.id}
      data-final={entry.isFinal ? "true" : "false"}
    >
      {view.showSource && (
        <p className="lt-subtitle-source" data-role="source-text">
          {view.sourceText}
        </p>
      )}
      {view.showTarget && (
        <div>
          {view.usedTargetFallback && (
            <p className="lt-subtitle-fallback-tag">原文表示（同一言語）</p>
          )}
          <p className="lt-subtitle-target" data-role="target-text">
            {view.targetText}
          </p>
        </div>
      )}
    </article>
  );
});

export function SubtitleStream({ entries, settings, isRunning }: SubtitleStreamProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const visibleEntries = useMemo(() => {
    if (settings.layoutMode === "compact") {
      return entries.slice(-3);
    }
    return entries;
  }, [entries, settings.layoutMode]);

  const latestFinalEntry = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].isFinal) return entries[i];
    }
    return null;
  }, [entries]);

  const latestAnnouncement = useMemo(() => {
    if (!latestFinalEntry) return "";
    const resolved = resolveSubtitleView(latestFinalEntry, settings.filterMode);
    return resolved.targetText || resolved.sourceText;
  }, [latestFinalEntry, settings.filterMode]);

  const scrollSignature = `${entries.length}:${entries[entries.length - 1]?.sourceText ?? ""}:${entries[entries.length - 1]?.translatedText ?? ""}`;

  useValueChange(scrollSignature, () => {
    if (!settings.autoScroll) return;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  });

  const styleVars = {
    "--subtitle-font-size": `${settings.fontSizePx}px`,
  } as CSSProperties;

  return (
    <main className="lt-subtitle-viewport">
      <div className="lt-main-inner flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollContainerRef}
          className="lt-subtitle-scroll"
          style={styleVars}
          aria-label="リアルタイム翻訳字幕"
          data-testid="subtitle-container"
        >
          {visibleEntries.length === 0 ? (
            <div className="flex h-full min-h-64 items-center justify-center">
              <EmptyState
                title={isRunning ? "音声を待機しています" : "翻訳はまだ開始されていません"}
                description={
                  isRunning
                    ? "話者の音声が入力されると、ここにリアルタイム字幕が表示されます。"
                    : "音声ソース（マイクまたは他タブ音声）と翻訳先言語を選択し、「翻訳を開始」を押してください。"
                }
              />
            </div>
          ) : (
            <div className="lt-subtitle-list">
              {visibleEntries.map((entry) => (
                <SubtitleRow
                  key={entry.id}
                  entry={entry}
                  filterMode={settings.filterMode}
                  layoutMode={settings.layoutMode}
                />
              ))}
            </div>
          )}
        </div>

        <div className="lt-sr-only" aria-live="polite" aria-atomic="true">
          {latestAnnouncement}
        </div>
      </div>
    </main>
  );
}
