import { EmptyState } from "@gdgjp/design-system";
import { useValueChange } from "@gdgjp/gdg-lib/react";
import { type CSSProperties, memo, useMemo, useRef } from "react";
import {
  type BidirectionalLanguagePair,
  resolveBidirectionalTexts,
  resolveSubtitleView,
} from "~/features/subtitles/state";
import type {
  BidirectionalSettings,
  DisplayFilterMode,
  DisplaySettings,
  SubtitleEntry,
} from "~/features/subtitles/types";
import { getLanguageLabel } from "~/features/translation/languages";

export interface SubtitleStreamProps {
  entries: SubtitleEntry[];
  settings: DisplaySettings;
  targetLanguageCode: string;
  isRunning: boolean;
  isPaused?: boolean;
  projectorMode?: boolean;
  bidirectional?: BidirectionalSettings;
}

const DualPaneEntryRow = memo(function DualPaneEntryRow({
  entry,
  text,
  roleKind,
}: {
  entry: SubtitleEntry;
  text: string;
  roleKind: "source" | "target";
}) {
  const stateClass = entry.isFinal ? "lt-subtitle-entry" : "lt-subtitle-entry lt-subtitle-interim";

  return (
    <article
      className={stateClass}
      data-subtitle-id={entry.id}
      data-final={entry.isFinal ? "true" : "false"}
    >
      <p
        className={roleKind === "source" ? "lt-subtitle-source" : "lt-subtitle-target"}
        data-role={roleKind === "source" ? "source-text" : "target-text"}
      >
        {text}
      </p>
    </article>
  );
});

const SinglePaneRow = memo(function SinglePaneRow({
  entry,
  filterMode,
  bidirectionalPair,
}: {
  entry: SubtitleEntry;
  filterMode: DisplayFilterMode;
  bidirectionalPair?: BidirectionalLanguagePair;
}) {
  const view = resolveSubtitleView(entry, filterMode, bidirectionalPair);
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

interface AlignedCell {
  text: string;
  roleKind: "source" | "target";
  lang?: string;
}

interface AlignedRow {
  entry: SubtitleEntry;
  cells: [AlignedCell, AlignedCell];
}

const AlignedEntryRow = memo(function AlignedEntryRow({ row }: { row: AlignedRow }) {
  const stateClass = row.entry.isFinal ? "lt-aligned-row" : "lt-aligned-row lt-subtitle-interim";

  return (
    <article
      className={stateClass}
      data-subtitle-id={row.entry.id}
      data-final={row.entry.isFinal ? "true" : "false"}
    >
      {row.cells.map((cell, index) => (
        <div
          key={index === 0 ? "a" : "b"}
          className="lt-aligned-cell"
          data-column={index === 0 ? "a" : "b"}
          lang={cell.lang}
        >
          {cell.text.length > 0 && (
            <p
              className={cell.roleKind === "source" ? "lt-subtitle-source" : "lt-subtitle-target"}
              data-role={cell.roleKind === "source" ? "source-text" : "target-text"}
            >
              {cell.text}
            </p>
          )}
        </div>
      ))}
    </article>
  );
});

function buildAlignedRows(
  entries: SubtitleEntry[],
  pair: BidirectionalLanguagePair | undefined,
): AlignedRow[] {
  return entries
    .map((entry): AlignedRow => {
      if (pair) {
        const { textA, textB } = resolveBidirectionalTexts(entry, pair.languageA, pair.languageB);
        return {
          entry,
          cells: [
            {
              text: textA,
              roleKind: entry.targetLanguageCode === pair.languageA ? "target" : "source",
              lang: pair.languageA,
            },
            {
              text: textB,
              roleKind: entry.targetLanguageCode === pair.languageB ? "target" : "source",
              lang: pair.languageB,
            },
          ],
        };
      }
      return {
        entry,
        cells: [
          { text: entry.sourceText.trim(), roleKind: "source", lang: entry.sourceLanguageCode },
          { text: entry.translatedText.trim(), roleKind: "target", lang: entry.targetLanguageCode },
        ],
      };
    })
    .filter((row) => row.cells.some((cell) => cell.text.length > 0));
}

interface PaneItem {
  entry: SubtitleEntry;
  text: string;
  roleKind: "source" | "target";
}

function buildBidirectionalPaneItems(
  entries: SubtitleEntry[],
  pair: BidirectionalLanguagePair,
  paneLanguage: string,
): PaneItem[] {
  return entries
    .map((entry): PaneItem => {
      const { textA, textB } = resolveBidirectionalTexts(entry, pair.languageA, pair.languageB);
      return {
        entry,
        text: paneLanguage === pair.languageA ? textA : textB,
        roleKind: entry.targetLanguageCode === paneLanguage ? "target" : "source",
      };
    })
    .filter((item) => item.text.length > 0);
}

function buildOneWayPaneItems(
  entries: SubtitleEntry[],
  roleKind: PaneItem["roleKind"],
): PaneItem[] {
  return entries
    .map((entry) => ({
      entry,
      text: (roleKind === "source" ? entry.sourceText : entry.translatedText).trim(),
      roleKind,
    }))
    .filter((item) => item.text.length > 0);
}

function resolveSinglePaneHeader(
  filterMode: DisplayFilterMode,
  targetLabel: string,
  bidirectional?: BidirectionalSettings,
): string {
  if (bidirectional?.mode === "bidirectional") {
    if (filterMode === "lang-a-only") {
      return `${getLanguageLabel(bidirectional.languageA)}のみ`;
    }
    if (filterMode === "lang-b-only") {
      return `${getLanguageLabel(bidirectional.languageB)}のみ`;
    }
  }
  if (filterMode === "lang-a-only") {
    return `翻訳（${targetLabel}）`;
  }
  if (filterMode === "lang-b-only" || filterMode === "source-only" || filterMode === "en-only") {
    return "原文（自動検出）";
  }
  if (filterMode === "ja-only") {
    return "日本語のみ";
  }
  return `翻訳（${targetLabel}）`;
}

export function SubtitleStream({
  entries,
  settings,
  targetLanguageCode,
  isRunning,
  isPaused = false,
  projectorMode = false,
  bidirectional,
}: SubtitleStreamProps) {
  const sourceScrollRef = useRef<HTMLDivElement | null>(null);
  const targetScrollRef = useRef<HTMLDivElement | null>(null);
  const singleScrollRef = useRef<HTMLDivElement | null>(null);
  const alignedScrollRef = useRef<HTMLDivElement | null>(null);

  const isBidirectional = bidirectional?.mode === "bidirectional";
  const bidirectionalPair = useMemo<BidirectionalLanguagePair | undefined>(
    () =>
      bidirectional && isBidirectional
        ? { languageA: bidirectional.languageA, languageB: bidirectional.languageB }
        : undefined,
    [bidirectional, isBidirectional],
  );

  const isDualPane = settings.filterMode === "both";
  const isAligned = isDualPane && settings.layoutMode === "two-column";
  const targetLabel = getLanguageLabel(targetLanguageCode);
  const langALabel = bidirectionalPair
    ? getLanguageLabel(bidirectionalPair.languageA)
    : targetLabel;
  const langBLabel = bidirectionalPair
    ? getLanguageLabel(bidirectionalPair.languageB)
    : "原文（自動検出）";

  const topPaneItems = useMemo(() => {
    const mapped = bidirectionalPair
      ? buildBidirectionalPaneItems(entries, bidirectionalPair, bidirectionalPair.languageA)
      : buildOneWayPaneItems(entries, "source");
    return settings.layoutMode === "compact" ? mapped.slice(-3) : mapped;
  }, [bidirectionalPair, entries, settings.layoutMode]);

  const bottomPaneItems = useMemo(() => {
    const mapped = bidirectionalPair
      ? buildBidirectionalPaneItems(entries, bidirectionalPair, bidirectionalPair.languageB)
      : buildOneWayPaneItems(entries, "target");
    return settings.layoutMode === "compact" ? mapped.slice(-3) : mapped;
  }, [bidirectionalPair, entries, settings.layoutMode]);

  const alignedRows = useMemo(
    () => (isAligned ? buildAlignedRows(entries, bidirectionalPair) : []),
    [bidirectionalPair, entries, isAligned],
  );

  const singleEntries = useMemo(() => {
    if (isDualPane) return [];
    const filtered = entries.filter((entry) => {
      const view = resolveSubtitleView(entry, settings.filterMode, bidirectionalPair);
      return view.showSource || view.showTarget;
    });
    return settings.layoutMode === "compact" ? filtered.slice(-3) : filtered;
  }, [bidirectionalPair, entries, isDualPane, settings.filterMode, settings.layoutMode]);

  const latestFinalEntry = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].isFinal) return entries[i];
    }
    return null;
  }, [entries]);

  const latestAnnouncement = useMemo(() => {
    if (!latestFinalEntry) return "";
    const resolved = resolveSubtitleView(latestFinalEntry, settings.filterMode, bidirectionalPair);
    return resolved.targetText || resolved.sourceText;
  }, [bidirectionalPair, latestFinalEntry, settings.filterMode]);

  const sourceScrollSignature = `${settings.layoutMode}:${settings.filterMode}:${topPaneItems.length}:${topPaneItems[topPaneItems.length - 1]?.text ?? ""}`;
  const targetScrollSignature = `${settings.layoutMode}:${settings.filterMode}:${bottomPaneItems.length}:${bottomPaneItems[bottomPaneItems.length - 1]?.text ?? ""}`;
  const singleScrollSignature = `${settings.layoutMode}:${settings.filterMode}:${singleEntries.length}:${singleEntries[singleEntries.length - 1]?.sourceText ?? ""}:${singleEntries[singleEntries.length - 1]?.translatedText ?? ""}`;

  const lastAlignedRow = alignedRows[alignedRows.length - 1];
  const alignedScrollSignature = `${settings.layoutMode}:${settings.filterMode}:${alignedRows.length}:${lastAlignedRow?.cells[0].text ?? ""}:${lastAlignedRow?.cells[1].text ?? ""}`;

  useValueChange(alignedScrollSignature, () => {
    if (!settings.autoScroll) return;
    const container = alignedScrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  });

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
    !isDualPane || isAligned || entries.length === 0
      ? "lt-subtitle-panes lt-subtitle-panes--single"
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
                    isPaused
                      ? "翻訳を一時停止しています"
                      : isRunning
                        ? "話し始めるのを待っています"
                        : projectorMode
                          ? "まもなく字幕が始まります"
                          : "まだ翻訳していません"
                  }
                  description={
                    isPaused
                      ? "マイクとタブの音声はつないだままです。「再開」を押すとすぐに続きを翻訳します。"
                      : isRunning
                        ? "声が届くと、ここに字幕が出ます。"
                        : projectorMode
                          ? "運営側で翻訳が始まると、ここに字幕が出ます。"
                          : "下で音声と言語を選んで「翻訳を開始」を押すと、ここに字幕が出ます。"
                  }
                />
              </div>
            </section>
          ) : isAligned ? (
            <section className="lt-subtitle-pane" aria-label="対訳字幕">
              <div className="lt-pane-header lt-aligned-header">
                <span>{isBidirectional ? langALabel : "原文（自動検出）"}</span>
                <span>{isBidirectional ? langBLabel : `翻訳（${targetLabel}）`}</span>
              </div>
              <div
                ref={alignedScrollRef}
                className="lt-pane-scroll"
                data-testid="aligned-subtitle-pane"
              >
                <div className="lt-aligned-list">
                  {alignedRows.map((row) => (
                    <AlignedEntryRow key={row.entry.id} row={row} />
                  ))}
                </div>
              </div>
            </section>
          ) : isDualPane ? (
            <>
              <section
                className="lt-subtitle-pane"
                aria-label={isBidirectional ? langALabel : "原文字幕"}
              >
                <div className="lt-pane-header">
                  <span>{isBidirectional ? langALabel : "原文（自動検出）"}</span>
                </div>
                <div
                  ref={sourceScrollRef}
                  className="lt-pane-scroll"
                  data-testid="source-subtitle-pane"
                >
                  {topPaneItems.length > 0 && (
                    <div className="lt-subtitle-list">
                      {topPaneItems.map((item) => (
                        <DualPaneEntryRow
                          key={item.entry.id}
                          entry={item.entry}
                          text={item.text}
                          roleKind={item.roleKind}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </section>

              <section
                className="lt-subtitle-pane"
                aria-label={isBidirectional ? langBLabel : "翻訳字幕"}
              >
                <div className="lt-pane-header">
                  <span>{isBidirectional ? langBLabel : `翻訳（${targetLabel}）`}</span>
                </div>
                <div
                  ref={targetScrollRef}
                  className="lt-pane-scroll"
                  data-testid="target-subtitle-pane"
                >
                  {bottomPaneItems.length > 0 && (
                    <div className="lt-subtitle-list">
                      {bottomPaneItems.map((item) => (
                        <DualPaneEntryRow
                          key={item.entry.id}
                          entry={item.entry}
                          text={item.text}
                          roleKind={item.roleKind}
                        />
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
                  {resolveSinglePaneHeader(settings.filterMode, targetLabel, bidirectional)}
                </span>
              </div>
              <div
                ref={singleScrollRef}
                className="lt-pane-scroll"
                data-testid="single-subtitle-pane"
              >
                <div className="lt-subtitle-list">
                  {singleEntries.map((entry) => (
                    <SinglePaneRow
                      key={entry.id}
                      entry={entry}
                      filterMode={settings.filterMode}
                      bidirectionalPair={bidirectionalPair}
                    />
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
