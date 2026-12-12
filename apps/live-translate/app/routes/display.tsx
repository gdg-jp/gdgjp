import { IconButton, Icons } from "@gdgjp/design-system";
import { useEventListener, useMountEffect } from "@gdgjp/gdg-lib/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { requireUser } from "~/features/auth/access.server";
import {
  clampFontSizePx,
  loadAudienceDisplaySettings,
  loadBidirectionalSettings,
  loadDisplaySettings,
  loadTargetLanguage,
  saveDisplaySettings,
} from "~/features/subtitles/storage";
import {
  type AudienceDisplaySettings,
  type BidirectionalSettings,
  DEFAULT_AUDIENCE_DISPLAY_SETTINGS,
  DEFAULT_BIDIRECTIONAL_SETTINGS,
  DEFAULT_DISPLAY_SETTINGS,
  type DisplayFilterMode,
  type DisplaySettings,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
  type ScreenViewPreset,
  type SubtitleEntry,
} from "~/features/subtitles/types";
import type { ConnectionStatus } from "~/features/translation/client";
import { DEFAULT_TARGET_LANGUAGE } from "~/features/translation/languages";
import { SubtitleStream } from "~/features/translator/components/SubtitleStream";
import {
  type SubtitleTransport,
  createDefaultSubtitleTransport,
  upsertSubtitleEntry,
} from "~/features/transport/transport";
import type { Route } from "./+types/display";

export function meta() {
  return [{ title: "プロジェクター表示 — GDG Japan Live Translate" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireUser(context.cloudflare.env, request);
  return null;
}

const FONT_STEP_PX = 4;

function resolveProjectorFilterMode(
  controllerFilterMode: DisplayFilterMode,
  projectorView: ScreenViewPreset,
  bidirectional: BidirectionalSettings,
): DisplayFilterMode {
  if (projectorView === "sync") {
    return controllerFilterMode;
  }
  if (projectorView === "both") {
    return "both";
  }
  if (projectorView === "lang-a") {
    return bidirectional.mode === "bidirectional" ? "lang-a-only" : "target-only";
  }
  return bidirectional.mode === "bidirectional" ? "lang-b-only" : "source-only";
}

export default function DisplayPage() {
  const [entries, setEntries] = useState<SubtitleEntry[]>([]);
  const [displaySettings, setDisplaySettings] = useState<DisplaySettings>(DEFAULT_DISPLAY_SETTINGS);
  const [targetLanguageCode, setTargetLanguageCode] = useState<string>(DEFAULT_TARGET_LANGUAGE);
  const [bidirectional, setBidirectional] = useState<BidirectionalSettings>(
    DEFAULT_BIDIRECTIONAL_SETTINGS,
  );
  const [audienceDisplay, setAudienceDisplay] = useState<AudienceDisplaySettings>(
    DEFAULT_AUDIENCE_DISPLAY_SETTINGS,
  );
  const [isRunning, setIsRunning] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("idle");
  const [isFullscreen, setIsFullscreen] = useState(false);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const transportRef = useRef<SubtitleTransport | null>(null);

  useMountEffect(() => {
    setDisplaySettings(loadDisplaySettings());
    setTargetLanguageCode(loadTargetLanguage());
    setBidirectional(loadBidirectionalSettings());
    setAudienceDisplay(loadAudienceDisplaySettings());
    setIsFullscreen(typeof document !== "undefined" && Boolean(document.fullscreenElement));

    const transport = createDefaultSubtitleTransport();
    transportRef.current = transport;
    const unsubscribe = transport.subscribe((message) => {
      switch (message.type) {
        case "state-snapshot":
          setEntries(message.state.entries);
          setDisplaySettings(message.state.settings);
          setTargetLanguageCode(message.state.targetLanguageCode);
          setIsRunning(message.state.isRunning);
          if (message.state.connectionStatus) {
            setConnectionStatus(message.state.connectionStatus);
          }
          if (message.state.bidirectional) {
            setBidirectional(message.state.bidirectional);
          }
          if (message.state.audienceDisplay) {
            setAudienceDisplay(message.state.audienceDisplay);
          }
          break;
        case "subtitle-sync":
          setEntries(message.entries);
          break;
        case "subtitle-upsert":
          setEntries((current) => upsertSubtitleEntry(current, message.entry));
          break;
        case "display-settings":
          setDisplaySettings(message.settings);
          break;
        case "target-language":
          setTargetLanguageCode(message.targetLanguageCode);
          break;
        case "session-state":
          setIsRunning(message.isRunning);
          if (message.connectionStatus) {
            setConnectionStatus(message.connectionStatus);
          }
          break;
        case "translation-config":
          setBidirectional(message.bidirectional);
          setAudienceDisplay(message.audienceDisplay);
          break;
        case "clear":
          setEntries([]);
          break;
      }
    });
    transport.publish({ type: "sync-request" });

    return () => {
      unsubscribe();
      transport.close();
      transportRef.current = null;
    };
  });

  useEventListener("document", "fullscreenchange", () => {
    setIsFullscreen(Boolean(document.fullscreenElement));
  });

  const effectiveSettings = useMemo<DisplaySettings>(
    () => ({
      ...displaySettings,
      filterMode: resolveProjectorFilterMode(
        displaySettings.filterMode,
        audienceDisplay.projectorView,
        bidirectional,
      ),
    }),
    [audienceDisplay.projectorView, bidirectional, displaySettings],
  );

  const adjustFontSize = useCallback((deltaPx: number) => {
    setDisplaySettings((current) => {
      const next: DisplaySettings = {
        ...current,
        fontSizePx: clampFontSizePx(current.fontSizePx + deltaPx),
      };
      saveDisplaySettings(next);
      transportRef.current?.publish({ type: "display-settings", settings: next });
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === "undefined") return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (shellRef.current?.requestFullscreen) {
        await shellRef.current.requestFullscreen();
      }
    } catch {}
  }, []);

  return (
    <div ref={shellRef} className="lt-projector-shell">
      <div className="lt-projector-overlay" role="toolbar" aria-label="プロジェクター表示操作">
        <IconButton
          variant="outline"
          size="sm"
          className="lt-touch-target"
          aria-label="文字サイズを小さくする"
          disabled={displaySettings.fontSizePx <= MIN_FONT_SIZE_PX}
          onClick={() => adjustFontSize(-FONT_STEP_PX)}
        >
          <Icons name="AArrowDown" size={16} aria-hidden="true" />
        </IconButton>
        <span className="px-2 text-sm font-semibold tabular-nums">
          {displaySettings.fontSizePx}px
        </span>
        <IconButton
          variant="outline"
          size="sm"
          className="lt-touch-target"
          aria-label="文字サイズを大きくする"
          disabled={displaySettings.fontSizePx >= MAX_FONT_SIZE_PX}
          onClick={() => adjustFontSize(FONT_STEP_PX)}
        >
          <Icons name="AArrowUp" size={16} aria-hidden="true" />
        </IconButton>
        <IconButton
          variant="outline"
          size="sm"
          className="lt-touch-target"
          aria-label={isFullscreen ? "フルスクリーンを解除" : "フルスクリーン表示"}
          onClick={() => {
            void toggleFullscreen();
          }}
        >
          <Icons name={isFullscreen ? "Minimize" : "Maximize"} size={16} aria-hidden="true" />
        </IconButton>
      </div>

      <SubtitleStream
        entries={entries}
        settings={effectiveSettings}
        targetLanguageCode={targetLanguageCode}
        isRunning={isRunning}
        isPaused={connectionStatus === "paused"}
        bidirectional={bidirectional}
        projectorMode
      />
    </div>
  );
}
