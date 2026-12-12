import { Badge, Button, IconButton, Icons, ThemeToggle } from "@gdgjp/design-system";
import { GdgAccountMenu } from "@gdgjp/gdg-lib/ui";
import type { ReactNode } from "react";
import type { BidirectionalSettings } from "~/features/subtitles/types";
import type { ConnectionStatus } from "~/features/translation/client";
import type { ActiveTranslationDirection } from "~/features/translation/dual-session";
import { getLanguageLabel } from "~/features/translation/languages";
import type { ShareTarget } from "./ShareDialog";
import type { SettingsSheetTab } from "./TranslationSettingsSheet";

export interface ControlHeaderProps {
  user: {
    name: string;
    email: string;
    image: string | null;
  };
  accountsUrl: string;
  connectionStatus: ConnectionStatus;
  statusDetail?: string;
  vadEnabled?: boolean;
  vadSpeaking?: boolean;
  bidirectional?: BidirectionalSettings;
  activeDirection?: ActiveTranslationDirection;
  isRoomSharing?: boolean;
  roomViewerCount?: number;
  hasContextContent?: boolean;
  contextOverLimit?: boolean;
  isContextApplied?: boolean;
  hasUnappliedContextChanges?: boolean;
  displayControls?: ReactNode;
  onOpenShare?: (target: ShareTarget) => void;
  onOpenContextDrawer?: () => void;
  onOpenSettings?: (tab?: SettingsSheetTab) => void;
}

function getStatusBadgeProps(
  status: ConnectionStatus,
  detail?: string,
): {
  label: string;
  tone: "neutral" | "info" | "success" | "warning" | "danger";
} {
  switch (status) {
    case "connecting":
      return { label: "接続中...", tone: "info" };
    case "connected":
      return { label: "翻訳中", tone: "success" };
    case "reconnecting":
      return { label: detail ?? "再接続中...", tone: "warning" };
    case "paused":
      return { label: "一時停止中", tone: "warning" };
    case "error":
      return { label: "エラー", tone: "danger" };
    default:
      return { label: "停止中", tone: "neutral" };
  }
}

export function ControlHeader({
  user,
  accountsUrl,
  connectionStatus,
  statusDetail,
  vadEnabled = true,
  vadSpeaking = false,
  bidirectional,
  activeDirection = "both",
  isRoomSharing = false,
  roomViewerCount = 0,
  hasContextContent = false,
  contextOverLimit = false,
  isContextApplied = false,
  hasUnappliedContextChanges = false,
  displayControls,
  onOpenShare,
  onOpenContextDrawer,
  onOpenSettings,
}: ControlHeaderProps) {
  const statusBadge = getStatusBadgeProps(connectionStatus, statusDetail);
  const isBidirectional = bidirectional?.mode === "bidirectional";
  const langALabel = bidirectional ? getLanguageLabel(bidirectional.languageA) : "";
  const langBLabel = bidirectional ? getLanguageLabel(bidirectional.languageB) : "";
  const isConnected = connectionStatus === "connected";

  return (
    <header className="lt-header">
      <div className="lt-header-inner lt-header-row">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <Icons name="Languages" size={22} aria-hidden="true" />
            <h1 className="text-lg font-semibold">GDG Live Translate</h1>
          </div>
          <Badge tone={statusBadge.tone} aria-live="polite">
            {statusBadge.label}
          </Badge>
          {isConnected && vadEnabled && !vadSpeaking && <Badge tone="neutral">発話待ち</Badge>}
          {isConnected && isBidirectional && activeDirection !== "both" && (
            <Badge tone="info">
              {activeDirection === "toA"
                ? `${langBLabel} → ${langALabel}`
                : `${langALabel} → ${langBLabel}`}
            </Badge>
          )}
          {isRoomSharing && <Badge tone="info">{roomViewerCount} 台が閲覧中</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenShare && (
            <>
              <Button
                variant="outline"
                size="md"
                className="lt-touch-target gap-1.5"
                onClick={() => onOpenShare("attendee")}
              >
                <Icons name="UsersRound" size={16} aria-hidden="true" />
                参加者用ページ
              </Button>
              <Button
                variant="outline"
                size="md"
                className="lt-touch-target gap-1.5"
                onClick={() => onOpenShare("projector")}
              >
                <Icons name="Projector" size={16} aria-hidden="true" />
                会場ディスプレイ
              </Button>
            </>
          )}
          {onOpenContextDrawer && (
            <Button
              variant="outline"
              size="md"
              className="lt-touch-target gap-1.5"
              onClick={onOpenContextDrawer}
            >
              <Icons name="BookText" size={16} aria-hidden="true" />
              用語・概要
              {contextOverLimit ? (
                <Badge tone="danger">超過</Badge>
              ) : hasUnappliedContextChanges ? (
                <Badge tone="warning">未反映</Badge>
              ) : isContextApplied ? (
                <Badge tone="success">反映中</Badge>
              ) : hasContextContent ? (
                <Badge tone="info">入力済み</Badge>
              ) : null}
            </Button>
          )}
          {displayControls}
          {onOpenSettings && (
            <IconButton
              variant="outline"
              size="md"
              className="lt-touch-target"
              aria-label="詳細設定を開く"
              onClick={() => onOpenSettings("vad")}
            >
              <Icons name="Settings" size={18} aria-hidden="true" />
            </IconButton>
          )}
          <ThemeToggle aria-label="テーマを切り替える" />
          <div className="lt-account-menu">
            <GdgAccountMenu
              accountUrl={`${accountsUrl}/dashboard`}
              onSignOut={() => window.location.assign("/auth/signout")}
              signOutLabel="ログアウト"
              user={user}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
