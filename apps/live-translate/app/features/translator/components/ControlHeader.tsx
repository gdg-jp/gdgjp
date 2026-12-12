import {
  Badge,
  Button,
  Icons,
  Inline,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  ThemeToggle,
  ToggleGroup,
  ToggleGroupItem,
} from "@gdgjp/design-system";
import { GdgAccountMenu } from "@gdgjp/gdg-lib/ui";
import type { AudioInputDeviceOption } from "~/features/audio/capture";
import type { AudioSourceType, BidirectionalSettings } from "~/features/subtitles/types";
import type { ConnectionStatus } from "~/features/translation/client";
import type { ActiveTranslationDirection } from "~/features/translation/dual-session";
import { getLanguageLabel } from "~/features/translation/languages";
import { LanguageCombobox } from "./LanguageCombobox";
import type { SettingsSheetTab } from "./TranslationSettingsSheet";

export interface ControlHeaderProps {
  user: {
    name: string;
    email: string;
    image: string | null;
  };
  accountsUrl: string;
  canOperate: boolean;
  connectionStatus: ConnectionStatus;
  statusDetail?: string;
  isRunning: boolean;
  isPaused?: boolean;
  hasActivePipeline?: boolean;
  audioSource: AudioSourceType;
  onAudioSourceChange: (source: AudioSourceType) => void;
  devices: AudioInputDeviceOption[];
  selectedDeviceId: string;
  onSelectedDeviceChange: (deviceId: string) => void;
  targetLanguageCode: string;
  onTargetLanguageChange: (code: string) => void;
  inputLevel: number;
  vadEnabled?: boolean;
  vadSpeaking?: boolean;
  activeSourceCount?: number;
  pendingSplitTabTarget?: "toB" | null;
  bidirectional?: BidirectionalSettings;
  activeDirection?: ActiveTranslationDirection;
  isRoomSharing?: boolean;
  roomViewerCount?: number;
  micSupported: boolean;
  tabSupported: boolean;
  contextOverLimit?: boolean;
  isContextApplied?: boolean;
  hasUnappliedContextChanges?: boolean;
  onStart: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onStop: () => void;
  onOpenSettings?: (tab?: SettingsSheetTab) => void;
  onConnectPendingSplitTab?: () => void;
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
      return { label: "未接続", tone: "neutral" };
  }
}

export function ControlHeader({
  user,
  accountsUrl,
  canOperate,
  connectionStatus,
  statusDetail,
  isRunning,
  isPaused = false,
  hasActivePipeline = isRunning || isPaused,
  audioSource,
  onAudioSourceChange,
  devices,
  selectedDeviceId,
  onSelectedDeviceChange,
  targetLanguageCode,
  onTargetLanguageChange,
  inputLevel,
  vadEnabled = true,
  vadSpeaking = false,
  activeSourceCount = 0,
  pendingSplitTabTarget = null,
  bidirectional,
  activeDirection = "both",
  isRoomSharing = false,
  roomViewerCount = 0,
  micSupported,
  tabSupported,
  contextOverLimit = false,
  isContextApplied = false,
  hasUnappliedContextChanges = false,
  onStart,
  onPause,
  onResume,
  onStop,
  onOpenSettings,
  onConnectPendingSplitTab,
}: ControlHeaderProps) {
  const statusBadge = getStatusBadgeProps(connectionStatus, statusDetail);
  const levelPercent = Math.round(Math.min(1, Math.max(0, inputLevel)) * 100);
  const selectableDevices = devices.filter((device) => device.deviceId.trim().length > 0);
  const isBidirectional = bidirectional?.mode === "bidirectional";
  const isSplitBidirectional = isBidirectional && bidirectional?.inputRouting === "split";
  const startDisabled =
    !canOperate ||
    contextOverLimit ||
    (isSplitBidirectional
      ? !micSupported && !tabSupported
      : audioSource === "mic"
        ? !micSupported
        : !tabSupported);
  const langALabel = bidirectional ? getLanguageLabel(bidirectional.languageA) : "";
  const langBLabel = bidirectional ? getLanguageLabel(bidirectional.languageB) : "";

  return (
    <header className="lt-header">
      <div className="lt-header-inner space-y-3">
        <div className="lt-header-row">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2">
              <Icons name="Languages" size={22} aria-hidden="true" />
              <h1 className="text-lg font-semibold">GDG Live Translate</h1>
            </div>
            <Badge tone={statusBadge.tone} aria-live="polite">
              {statusBadge.label}
            </Badge>
            {connectionStatus === "connected" && vadEnabled && !vadSpeaking && (
              <Badge tone="neutral">無音待機中</Badge>
            )}
            {isBidirectional && bidirectional && (
              <Badge tone="info">
                {activeDirection === "toA"
                  ? `${langBLabel} → ${langALabel}`
                  : activeDirection === "toB"
                    ? `${langALabel} → ${langBLabel}`
                    : `双方向: ${langALabel} ⇄ ${langBLabel}`}
              </Badge>
            )}
            {isRoomSharing && <Badge tone="info">共有中 ({roomViewerCount}人)</Badge>}
            {isContextApplied && !hasUnappliedContextChanges && (
              <Badge tone="info">コンテキスト適用中</Badge>
            )}
            {hasUnappliedContextChanges && <Badge tone="warning">コンテキスト未適用</Badge>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isPaused ? (
              <>
                <Button
                  variant="primary"
                  size="lg"
                  className="lt-touch-target"
                  disabled={!canOperate || contextOverLimit}
                  onClick={onResume ?? onStart}
                >
                  <Icons name="Play" size={18} aria-hidden="true" />
                  再開
                </Button>
                <Button variant="danger" size="lg" className="lt-touch-target" onClick={onStop}>
                  <Icons name="MicOff" size={18} aria-hidden="true" />
                  翻訳を停止
                </Button>
              </>
            ) : isRunning ? (
              <>
                {onPause && (
                  <Button variant="outline" size="lg" className="lt-touch-target" onClick={onPause}>
                    <Icons name="Pause" size={18} aria-hidden="true" />
                    一時停止
                  </Button>
                )}
                <Button variant="danger" size="lg" className="lt-touch-target" onClick={onStop}>
                  <Icons name="MicOff" size={18} aria-hidden="true" />
                  翻訳を停止
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                size="lg"
                className="lt-touch-target"
                disabled={startDisabled}
                onClick={onStart}
              >
                <Icons name="Play" size={18} aria-hidden="true" />
                翻訳を開始
              </Button>
            )}
            {onOpenSettings && (
              <Button
                variant="outline"
                size="lg"
                className="lt-touch-target gap-1.5"
                aria-label="翻訳・省コスト・表示設定を開く"
                onClick={() => onOpenSettings("vad")}
              >
                <Icons name="Settings" size={18} aria-hidden="true" />
                設定
              </Button>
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

        <div className="lt-header-row">
          <Inline className="items-center">
            {isSplitBidirectional ? (
              <>
                <Button
                  variant="outline"
                  size="md"
                  className="lt-touch-target gap-1.5"
                  disabled={!onOpenSettings}
                  onClick={() => onOpenSettings?.("bidirectional")}
                >
                  <Icons name="Mic" size={16} aria-hidden="true" />
                  方向別入力（{langALabel} / {langBLabel}）
                </Button>
                {pendingSplitTabTarget === "toB" && onConnectPendingSplitTab && (
                  <Button
                    variant="primary"
                    size="md"
                    className="lt-touch-target gap-1.5"
                    onClick={onConnectPendingSplitTab}
                  >
                    <Icons name="MonitorCheck" size={16} aria-hidden="true" />
                    {langBLabel}用タブ音声を接続
                  </Button>
                )}
              </>
            ) : (
              <>
                <ToggleGroup
                  type="single"
                  className="lt-toggle-group"
                  aria-label="音声ソース選択"
                  value={audioSource}
                  onValueChange={(value) => {
                    if (value === "mic" || value === "tab") {
                      onAudioSourceChange(value);
                    }
                  }}
                  disabled={hasActivePipeline}
                >
                  <ToggleGroupItem value="mic" className="lt-touch-target gap-1.5 px-3">
                    <Icons name="Mic" size={16} aria-hidden="true" />
                    マイク
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="tab"
                    className="lt-touch-target gap-1.5 px-3"
                    disabled={!tabSupported || hasActivePipeline}
                  >
                    <Icons name="MonitorCheck" size={16} aria-hidden="true" />
                    他のタブの音声
                  </ToggleGroupItem>
                </ToggleGroup>

                {audioSource === "mic" && (
                  <div className="min-w-52 max-w-xs">
                    <Select
                      value={selectedDeviceId}
                      onValueChange={onSelectedDeviceChange}
                      disabled={hasActivePipeline || selectableDevices.length === 0}
                    >
                      <SelectTrigger aria-label="マイク入力デバイス">
                        <SelectValue
                          placeholder={
                            selectableDevices.length === 0
                              ? "既定のマイク（開始時に許可）"
                              : "マイクを選択"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {selectableDevices.map((device) => (
                          <SelectItem key={device.deviceId} value={device.deviceId}>
                            {device.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {activeSourceCount >= 2 && onOpenSettings && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="lt-touch-target gap-1"
                    onClick={() => onOpenSettings("vad")}
                  >
                    <Icons name="AudioLines" size={14} aria-hidden="true" />
                    複数入力 ({activeSourceCount})
                  </Button>
                )}
              </>
            )}

            {isBidirectional && bidirectional ? (
              <Button
                variant="outline"
                size="md"
                className="lt-touch-target gap-1.5"
                disabled={!onOpenSettings}
                onClick={() => onOpenSettings?.("bidirectional")}
              >
                <Icons name="RefreshCw" size={16} aria-hidden="true" />
                {langALabel} ⇄ {langBLabel}
              </Button>
            ) : (
              <LanguageCombobox
                value={targetLanguageCode}
                onChange={onTargetLanguageChange}
                disabled={hasActivePipeline}
              />
            )}
          </Inline>

          <Inline className="items-center">
            <div className="flex items-center gap-2">
              <Icons name="AudioLines" size={16} aria-hidden="true" />
              <span className="text-xs text-muted">入力レベル</span>
              <div
                className="lt-meter-track"
                role="meter"
                aria-label="入力音声レベル"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={levelPercent}
              >
                <div className="lt-meter-fill" style={{ width: `${levelPercent}%` }} />
              </div>
            </div>
          </Inline>
        </div>
      </div>
    </header>
  );
}
