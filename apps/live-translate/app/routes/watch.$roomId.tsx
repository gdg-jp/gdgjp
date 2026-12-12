import {
  Badge,
  IconButton,
  Icons,
  Inline,
  ThemeToggle,
  ToggleGroup,
  ToggleGroupItem,
} from "@gdgjp/design-system";
import { useEventListener, useMountEffect } from "@gdgjp/gdg-lib/react";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { clampFontSizePx } from "~/features/subtitles/storage";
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
  type SubtitleLayoutMode,
  type ViewerRolePreset,
  isSubtitleLayoutMode,
} from "~/features/subtitles/types";
import type { ConnectionStatus } from "~/features/translation/client";
import { DEFAULT_TARGET_LANGUAGE, getLanguageLabel } from "~/features/translation/languages";
import { SubtitleStream } from "~/features/translator/components/SubtitleStream";
import { upsertSubtitleEntry } from "~/features/transport/transport";
import {
  type RoomConnectionStatus,
  WebSocketRoomViewer,
  buildRoomWebSocketUrl,
} from "~/features/transport/websocket-transport";

export function meta() {
  return [{ title: "リアルタイム字幕ビューアー — GDG Japan Live Translate" }];
}

const FONT_STEP_PX = 4;

function presetToFilterMode(
  preset: ScreenViewPreset | ViewerRolePreset | null,
  bidirectional: BidirectionalSettings,
  fallbackFilterMode: DisplayFilterMode,
): DisplayFilterMode {
  if (!preset || preset === "sync") {
    return fallbackFilterMode;
  }
  if (preset === "both") {
    return "both";
  }
  if (preset === "lang-a") {
    return bidirectional.mode === "bidirectional" ? "lang-a-only" : "target-only";
  }
  return bidirectional.mode === "bidirectional" ? "lang-b-only" : "source-only";
}

function parseQueryLang(
  raw: string | null,
):
  | "both"
  | "lang-a"
  | "lang-b"
  | "source-only"
  | "target-only"
  | "lang-a-only"
  | "lang-b-only"
  | null {
  if (raw === "both" || raw === "lang-a" || raw === "lang-b") return raw;
  if (
    raw === "source-only" ||
    raw === "target-only" ||
    raw === "lang-a-only" ||
    raw === "lang-b-only"
  ) {
    return raw;
  }
  return null;
}

function getViewerStatusBadge(
  roomStatus: RoomConnectionStatus,
  sessionStatus: ConnectionStatus,
  isRunning: boolean,
): { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" } {
  if (roomStatus === "closed") {
    return { label: "配信終了", tone: "neutral" };
  }
  if (roomStatus === "reconnecting") {
    return { label: "再接続中...", tone: "warning" };
  }
  if (roomStatus === "error") {
    return { label: "接続エラー", tone: "danger" };
  }
  if (roomStatus === "connecting" || roomStatus === "idle") {
    return { label: "接続中...", tone: "info" };
  }
  if (sessionStatus === "paused") {
    return { label: "一時停止中", tone: "warning" };
  }
  if (isRunning) {
    return { label: "ライブ配信中", tone: "success" };
  }
  return { label: "待機中", tone: "info" };
}

export default function WatchRoomPage() {
  const { roomId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawMode = searchParams.get("mode");
  const viewerRole =
    rawMode === "projector" ? "projector" : rawMode === "speaker" ? "speaker" : "attendee";
  const queryLang = parseQueryLang(searchParams.get("lang"));

  const [roomStatus, setRoomStatus] = useState<RoomConnectionStatus>("connecting");
  const [entries, setEntries] = useState<SubtitleEntry[]>([]);
  const [hostSettings, setHostSettings] = useState<DisplaySettings>(DEFAULT_DISPLAY_SETTINGS);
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

  const [localFilterMode, setLocalFilterMode] = useState<DisplayFilterMode | null>(null);
  const [localLayoutMode, setLocalLayoutMode] = useState<SubtitleLayoutMode | null>(() => {
    const raw = searchParams.get("layout");
    return isSubtitleLayoutMode(raw) ? raw : null;
  });
  const [localFontSizePx, setLocalFontSizePx] = useState<number | null>(() => {
    const raw = Number(searchParams.get("size"));
    return Number.isFinite(raw) && raw > 0 ? clampFontSizePx(raw) : null;
  });
  const [attendeeUrl, setAttendeeUrl] = useState("");

  const shellRef = useRef<HTMLDivElement | null>(null);

  useMountEffect(() => {
    setIsFullscreen(typeof document !== "undefined" && Boolean(document.fullscreenElement));
    if (!roomId || typeof window === "undefined") {
      setRoomStatus("closed");
      return;
    }

    setAttendeeUrl(`${window.location.origin}/watch/${encodeURIComponent(roomId)}?mode=attendee`);
    const wsUrl = buildRoomWebSocketUrl(window.location.origin, roomId, "viewer");
    const viewer = new WebSocketRoomViewer(wsUrl, {
      onStatusChange: (status) => {
        setRoomStatus(status);
      },
      onRoomClosed: () => {
        setRoomStatus("closed");
        setIsRunning(false);
      },
      onMessage: (message) => {
        switch (message.type) {
          case "state-snapshot":
            setEntries(message.state.entries);
            setHostSettings(message.state.settings);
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
            setHostSettings(message.settings);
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
      },
    });
    viewer.start();
    return () => {
      viewer.close();
    };
  });

  useEventListener("document", "fullscreenchange", () => {
    setIsFullscreen(Boolean(document.fullscreenElement));
  });

  const defaultFilterFromConfig = useMemo<DisplayFilterMode>(() => {
    if (
      queryLang === "source-only" ||
      queryLang === "target-only" ||
      queryLang === "lang-a-only" ||
      queryLang === "lang-b-only"
    ) {
      return queryLang;
    }
    if (queryLang) {
      return presetToFilterMode(queryLang, bidirectional, hostSettings.filterMode);
    }
    if (viewerRole === "projector") {
      return presetToFilterMode(
        audienceDisplay.projectorView,
        bidirectional,
        hostSettings.filterMode,
      );
    }
    if (viewerRole === "speaker") {
      return presetToFilterMode(
        audienceDisplay.speakerDefaultView,
        bidirectional,
        hostSettings.filterMode,
      );
    }
    return presetToFilterMode(
      audienceDisplay.attendeeDefaultView,
      bidirectional,
      hostSettings.filterMode,
    );
  }, [
    audienceDisplay.attendeeDefaultView,
    audienceDisplay.projectorView,
    audienceDisplay.speakerDefaultView,
    bidirectional,
    hostSettings.filterMode,
    queryLang,
    viewerRole,
  ]);

  const effectiveSettings = useMemo<DisplaySettings>(() => {
    const activeFilter = localFilterMode ?? defaultFilterFromConfig;
    return {
      filterMode: activeFilter,
      layoutMode: localLayoutMode ?? hostSettings.layoutMode,
      fontSizePx: localFontSizePx ?? hostSettings.fontSizePx,
      autoScroll: hostSettings.autoScroll,
    };
  }, [
    defaultFilterFromConfig,
    hostSettings.autoScroll,
    hostSettings.fontSizePx,
    hostSettings.layoutMode,
    localFilterMode,
    localFontSizePx,
    localLayoutMode,
  ]);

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

  const isBidirectional = bidirectional.mode === "bidirectional";
  const targetLabel = getLanguageLabel(targetLanguageCode);
  const langALabel = getLanguageLabel(bidirectional.languageA);
  const langBLabel = getLanguageLabel(bidirectional.languageB);
  const statusBadge = getViewerStatusBadge(roomStatus, connectionStatus, isRunning);

  const normalizedToggleValue = useMemo(() => {
    const mode = effectiveSettings.filterMode;
    if (mode === "both") return "both";
    if (isBidirectional) {
      if (mode === "lang-a-only" || mode === "target-only") return "lang-a-only";
      return "lang-b-only";
    }
    if (mode === "source-only" || mode === "en-only" || mode === "lang-b-only") {
      return "source-only";
    }
    return "target-only";
  }, [effectiveSettings.filterMode, isBidirectional]);

  const adjustFontSize = (delta: number) => {
    const next = clampFontSizePx((localFontSizePx ?? hostSettings.fontSizePx) + delta);
    setLocalFontSizePx(next);
    if (viewerRole === "projector") {
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          params.set("size", String(next));
          return params;
        },
        { replace: true, preventScrollReset: true },
      );
    }
  };

  if (viewerRole === "projector") {
    return (
      <div ref={shellRef} className="lt-projector-shell">
        <div className="lt-projector-overlay" role="toolbar" aria-label="プロジェクター表示操作">
          <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
          <IconButton
            variant="outline"
            size="sm"
            className="lt-touch-target"
            aria-label="文字サイズを小さくする"
            disabled={effectiveSettings.fontSizePx <= MIN_FONT_SIZE_PX}
            onClick={() => adjustFontSize(-FONT_STEP_PX)}
          >
            <Icons name="AArrowDown" size={16} aria-hidden="true" />
          </IconButton>
          <span className="px-2 text-sm font-semibold tabular-nums">
            {effectiveSettings.fontSizePx}px
          </span>
          <IconButton
            variant="outline"
            size="sm"
            className="lt-touch-target"
            aria-label="文字サイズを大きくする"
            disabled={effectiveSettings.fontSizePx >= MAX_FONT_SIZE_PX}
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

        {entries.length === 0 && attendeeUrl ? (
          <section className="lt-projector-waiting" aria-label="開始前の案内">
            <div className="lt-projector-waiting-qr">
              <QRCodeSVG
                value={attendeeUrl}
                size={320}
                marginSize={2}
                title="参加者用ページの QR コード"
              />
            </div>
            <div className="space-y-3">
              <p className="lt-projector-waiting-title">まもなく字幕が始まります</p>
              <p className="lt-projector-waiting-text">
                QR コードを読み取ると、お手元のスマートフォンでも字幕を読めます。
              </p>
              <p className="lt-projector-waiting-text" lang="en">
                Scan the QR code to read live captions on your phone.
              </p>
            </div>
          </section>
        ) : (
          <SubtitleStream
            entries={entries}
            settings={effectiveSettings}
            targetLanguageCode={targetLanguageCode}
            isRunning={isRunning}
            isPaused={connectionStatus === "paused"}
            bidirectional={bidirectional}
            projectorMode
          />
        )}
      </div>
    );
  }

  return (
    <div ref={shellRef} className="lt-shell">
      <header className="lt-header lt-watch-header">
        <div className="lt-header-inner flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Icons name="Languages" size={20} aria-hidden="true" />
              <h1 className="text-base font-semibold">
                {viewerRole === "speaker" ? "登壇者モニター" : "GDG Live Translate"}
              </h1>
            </div>
            <Badge tone={statusBadge.tone} aria-live="polite">
              {statusBadge.label}
            </Badge>
            {isBidirectional && (
              <Badge tone="info">
                双方向: {langALabel} ⇄ {langBLabel}
              </Badge>
            )}
          </div>

          <Inline className="items-center">
            <ToggleGroup
              type="single"
              className="lt-toggle-group"
              aria-label="表示言語を選択"
              value={normalizedToggleValue}
              onValueChange={(value) => {
                if (value) {
                  setLocalFilterMode(value as DisplayFilterMode);
                }
              }}
            >
              <ToggleGroupItem value="both" className="lt-touch-target px-3">
                両方表示
              </ToggleGroupItem>
              {isBidirectional ? (
                <>
                  <ToggleGroupItem value="lang-a-only" className="lt-touch-target px-3">
                    {langALabel}のみ
                  </ToggleGroupItem>
                  <ToggleGroupItem value="lang-b-only" className="lt-touch-target px-3">
                    {langBLabel}のみ
                  </ToggleGroupItem>
                </>
              ) : (
                <>
                  <ToggleGroupItem value="target-only" className="lt-touch-target px-3">
                    {targetLabel}のみ
                  </ToggleGroupItem>
                  <ToggleGroupItem value="source-only" className="lt-touch-target px-3">
                    原文のみ
                  </ToggleGroupItem>
                </>
              )}
            </ToggleGroup>

            <div className="flex items-center gap-1">
              <IconButton
                variant="outline"
                size="sm"
                className="lt-touch-target"
                aria-label="文字サイズを小さくする"
                disabled={effectiveSettings.fontSizePx <= MIN_FONT_SIZE_PX}
                onClick={() => adjustFontSize(-FONT_STEP_PX)}
              >
                <Icons name="AArrowDown" size={16} aria-hidden="true" />
              </IconButton>
              <span className="w-12 text-center text-sm font-semibold tabular-nums">
                {effectiveSettings.fontSizePx}px
              </span>
              <IconButton
                variant="outline"
                size="sm"
                className="lt-touch-target"
                aria-label="文字サイズを大きくする"
                disabled={effectiveSettings.fontSizePx >= MAX_FONT_SIZE_PX}
                onClick={() => adjustFontSize(FONT_STEP_PX)}
              >
                <Icons name="AArrowUp" size={16} aria-hidden="true" />
              </IconButton>
            </div>

            <ThemeToggle aria-label="テーマを切り替える" />
          </Inline>
        </div>
      </header>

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
