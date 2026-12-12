import { EmptyState } from "@gdgjp/design-system";
import { useValueChange } from "@gdgjp/gdg-lib/react";
import { type CSSProperties, memo, useMemo, useRef } from "react";
import { resolveSubtitleView } from "~/features/subtitles/state";
import type { DisplayFilterMode, DisplaySettings, SubtitleEntry } from "~/features/subtitles/types";
import { getLanguageLabel } from "~/features/translation/languages";

export interface SubtitleStreamProps {
  entries: SubtitleEntry[];
  settings: DisplaySettings;
  targetLanguageCode: string;
  isRunning: boolean;
  projectorMode?: boolean;
}

const DualPaneEntryRow = memo(function DualPaneEntryRow({
  entry,
  kind,
}: {
  entry: SubtitleEntry;
  kind: "source" | "target";
}) {
  const text = kind === "source" ? entry.sourceText.trim() : entry.translatedText.trim();
  const stateClass = entry.isFinal ? "lt-subtitle-entry" : "lt-subtitle-entry lt-subtitle-interim";

  return (
    <article
      className={stateClass}
      data-subtitle-id={entry.id}
      data-final={entry.isFinal ? "true" : "false"}
    >
      <p
        className={kind === "source" ? "lt-subtitle-source" : "lt-subtitle-target"}
        data-role={kind === "source" ? "source-text" : "target-text"}
      >
        {text}
      </p>
    </article>
  );
});

const SinglePaneRow = memo(function SinglePaneRow({
  entry,
  filterMode,
}: {
  entry: SubtitleEntry;
  filterMode: DisplayFilterMode;
}) {
  const view = resolveSubtitleView(entry, filterMode);
  if (!view.showSource && !view.showTarget) {
    return null;
  }

  const stateClass = entry.isFinal ? "lt-subtitle-entry" : "lt-subtitle-entry lt-subtitle-interim";

  return (
    <article
      className={`${stateClass} space-y-2`}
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

export function SubtitleStream({
  entries,
  settings,
  targetLanguageCode,
  isRunning,
  projectorMode = false,
}: SubtitleStreamProps) {
  const sourceScrollRef = useRef<HTMLDivElement | null>(null);
  const targetScrollRef = useRef<HTMLDivElement | null>(null);
  const singleScrollRef = useRef<HTMLDivElement | null>(null);

  const isDualPane = settings.filterMode === "both";
  const targetLabel = getLanguageLabel(targetLanguageCode);

  const sourceEntries = useMemo(() => {
    const filtered = entries.filter((entry) => entry.sourceText.trim().length > 0);
    return settings.layoutMode === "compact" ? filtered.slice(-3) : filtered;
  }, [entries, settings.layoutMode]);

  const targetEntries = useMemo(() => {
    const filtered = entries.filter((entry) => entry.translatedText.trim().length > 0);
    return settings.layoutMode === "compact" ? filtered.slice(-3) : filtered;
  }, [entries, settings.layoutMode]);

  const singleEntries = useMemo(() => {
    if (isDualPane) return [];
    const filtered = entries.filter((entry) => {
      const view = resolveSubtitleView(entry, settings.filterMode);
      return view.showSource || view.showTarget;
    });
    return settings.layoutMode === "compact" ? filtered.slice(-3) : filtered;
  }, [entries, isDualPane, settings.filterMode, settings.layoutMode]);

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

  const sourceScrollSignature = `${settings.layoutMode}:${settings.filterMode}:${sourceEntries.length}:${sourceEntries[sourceEntries.length - 1]?.sourceText ?? ""}`;
  const targetScrollSignature = `${settings.layoutMode}:${settings.filterMode}:${targetEntries.length}:${targetEntries[targetEntries.length - 1]?.translatedText ?? ""}`;
  const singleScrollSignature = `${settings.layoutMode}:${settings.filterMode}:${singleEntries.length}:${singleEntries[singleEntries.length - 1]?.sourceText ?? ""}:${singleEntries[singleEntries.length - 1]?.translatedText ?? ""}`;

  useValueChange(sourceScrollSignature, () => {
    if (!settings.autoScroll) return;
    const container = sourceScrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  });

  useValueChange(targetScrollSignature, () => {
    if (!settings.autoScroll) return;
    const container = targetScrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  });

  useValueChange(singleScrollSignature, () => {
    if (!settings.autoScroll) return;
    const container = singleScrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  });

  const styleVars = {
    "--subtitle-font-size": `${settings.fontSizePx}px`,
  } as CSSProperties;

  const baseContainerClassName =
    !isDualPane || entries.length === 0
      ? "lt-subtitle-panes lt-subtitle-panes--single"
      : settings.layoutMode === "two-column"
        ? "lt-subtitle-panes lt-subtitle-panes--two-column"
        : "lt-subtitle-panes lt-subtitle-panes--stacked";

  const containerClassName = projectorMode
    ? `${baseContainerClassName} lt-subtitle-panes--projector`
    : baseContainerClassName;

  const viewportClassName = projectorMode
    ? "lt-subtitle-viewport lt-subtitle-viewport--projector"
    : "lt-subtitle-viewport";

  return (
    <main className={viewportClassName}>
      <div
        className={
          projectorMode
            ? "flex min-h-0 flex-1 flex-col"
            : "lt-main-inner flex min-h-0 flex-1 flex-col"
        }
      >
        <div
          className={containerClassName}
          style={styleVars}
          aria-label="リアルタイム翻訳字幕"
          data-testid="subtitle-container"
        >
          {entries.length === 0 ? (
            <section className="lt-subtitle-pane">
              <div className="lt-pane-scroll flex items-center justify-center">
                <EmptyState
                  title={
                    isRunning
                      ? "音声を待機しています"
                      : projectorMode
                        ? "コントローラーからの配信を待機中"
                        : "翻訳はまだ開始されていません"
                  }
                  description={
                    isRunning
                      ? "話者の音声が入力されると、ここにリアルタイム字幕が表示されます。"
                      : projectorMode
                        ? "コントローラー画面で翻訳を開始すると、この画面に字幕と表示設定が自動同期されます。"
                        : "音声ソース（マイクまたは他タブ音声）と翻訳先言語を選択し、「翻訳を開始」を押してください。"
                  }
                />
              </div>
            </section>
          ) : isDualPane ? (
            <>
              <section className="lt-subtitle-pane" aria-label="原文字幕">
                <div className="lt-pane-header">
                  <span>原文（自動検出）</span>
                </div>
                <div
                  ref={sourceScrollRef}
                  className="lt-pane-scroll"
                  data-testid="source-subtitle-pane"
                >
                  {sourceEntries.length > 0 && (
                    <div className="lt-subtitle-list">
                      {sourceEntries.map((entry) => (
                        <DualPaneEntryRow key={entry.id} entry={entry} kind="source" />
                      ))}
                    </div>
                  )}
                </div>
              </section>

              <section className="lt-subtitle-pane" aria-label="翻訳字幕">
                <div className="lt-pane-header">
                  <span>翻訳（{targetLabel}）</span>
                </div>
                <div
                  ref={targetScrollRef}
                  className="lt-pane-scroll"
                  data-testid="target-subtitle-pane"
                >
                  {targetEntries.length > 0 && (
                    <div className="lt-subtitle-list">
                      {targetEntries.map((entry) => (
                        <DualPaneEntryRow key={entry.id} entry={entry} kind="target" />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </>
          ) : (
            <section className="lt-subtitle-pane">
              <div className="lt-pane-header">
                <span>
                  {settings.filterMode === "source-only" || settings.filterMode === "en-only"
                    ? "原文（自動検出）"
                    : `翻訳（${targetLabel}）`}
                </span>
              </div>
              <div
                ref={singleScrollRef}
                className="lt-pane-scroll"
                data-testid="single-subtitle-pane"
              >
                <div className="lt-subtitle-list">
                  {singleEntries.map((entry) => (
                    <SinglePaneRow key={entry.id} entry={entry} filterMode={settings.filterMode} />
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>

        <div className="lt-sr-only" aria-live="polite" aria-atomic="true">
          {latestAnnouncement}
        </div>
      </div>
    </main>
  );
}
