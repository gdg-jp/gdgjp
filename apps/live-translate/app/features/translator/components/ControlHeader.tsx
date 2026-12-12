import {
  Badge,
  Button,
  Checkbox,
  Icons,
  Inline,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ThemeToggle,
} from "@gdgjp/design-system";
import { GdgAccountMenu } from "@gdgjp/gdg-lib/ui";
import type { ActiveAudioSource, AudioInputDeviceOption } from "~/features/audio/capture";
import type { AudioSourceType, BidirectionalSettings } from "~/features/subtitles/types";
import type { ConnectionStatus } from "~/features/translation/client";
import type { ActiveTranslationDirection } from "~/features/translation/dual-session";
import { getLanguageLabel } from "~/features/translation/languages";
import type { StagedTabSource } from "../use-translator-session";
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
  audioSource?: AudioSourceType;
  onAudioSourceChange?: (source: AudioSourceType) => void;
  devices: AudioInputDeviceOption[];
  selectedDeviceId: string;
  onSelectedDeviceChange?: (deviceId: string) => void;
  selectedMicIds?: string[];
  useDefaultMic?: boolean;
  onToggleMicSelection?: (deviceId: string) => void;
  onToggleDefaultMic?: (enabled: boolean) => void;
  stagedTabSources?: StagedTabSource[];
  captureTabOnStart?: boolean;
  onCaptureTabOnStartChange?: (enabled: boolean) => void;
  onStageTabSource?: () => void;
  onRemoveStagedTabSource?: (id: string) => void;
  activeSources?: ActiveAudioSource[];
  onAddLiveTabSource?: () => void;
  onRemoveLiveSource?: (id: string) => void;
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
  audioSource: _audioSource,
  onAudioSourceChange: _onAudioSourceChange,
  devices,
  selectedDeviceId,
  onSelectedDeviceChange: _onSelectedDeviceChange,
  selectedMicIds,
  useDefaultMic = true,
  onToggleMicSelection,
  onToggleDefaultMic,
  stagedTabSources = [],
  captureTabOnStart = false,
  onCaptureTabOnStartChange,
  onStageTabSource,
  onRemoveStagedTabSource,
  activeSources = [],
  onAddLiveTabSource,
  onRemoveLiveSource,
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
  const effectiveMicIds = selectedMicIds ?? (selectedDeviceId ? [selectedDeviceId] : []);
  const activeMicSources = activeSources.filter(
    (item) => item.kind === "mic" && item.direction !== "toB",
  );
  const activeTabSources = activeSources.filter(
    (item) => item.kind === "tab" && item.direction !== "toB",
  );
  const hasSelectedMic = selectableDevices.length > 0 ? effectiveMicIds.length > 0 : useDefaultMic;
  const hasSelectedTab = stagedTabSources.length > 0 || captureTabOnStart;
  const isBidirectional = bidirectional?.mode === "bidirectional";
  const isSplitBidirectional = isBidirectional && bidirectional?.inputRouting === "split";
  const startDisabled =
    !canOperate ||
    contextOverLimit ||
    (isSplitBidirectional ? !micSupported && !tabSupported : !hasSelectedMic && !hasSelectedTab);
  const langALabel = bidirectional ? getLanguageLabel(bidirectional.languageA) : "";
  const langBLabel = bidirectional ? getLanguageLabel(bidirectional.languageB) : "";

  const micButtonText = (() => {
    if (hasActivePipeline) {
      if (activeMicSources.length === 0) return "マイク: オフ";
      if (activeMicSources.length === 1) return activeMicSources[0]?.label ?? "マイク 1台";
      return `マイク (${activeMicSources.length}台)`;
    }
    if (selectableDevices.length === 0) {
      return useDefaultMic ? "既定のマイク（開始時に許可）" : "マイク: オフ";
    }
    if (effectiveMicIds.length === 0) return "マイク: オフ";
    if (effectiveMicIds.length === 1) {
      return (
        selectableDevices.find((item) => item.deviceId === effectiveMicIds[0])?.label ??
        "マイク 1台"
      );
    }
    return `マイク (${effectiveMicIds.length}台)`;
  })();

  const tabButtonText = (() => {
    if (hasActivePipeline) {
      return activeTabSources.length > 0 ? `タブ音声 (${activeTabSources.length})` : "タブ音声";
    }
    if (stagedTabSources.length > 0) {
      return `タブ音声 (${stagedTabSources.length})`;
    }
    return captureTabOnStart ? "タブ音声 (開始時に選択)" : "タブ音声";
  })();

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
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      size="md"
                      className="lt-touch-target gap-1.5"
                      aria-label="マイク入力を選択"
                      disabled={!micSupported}
                    >
                      <Icons name="Mic" size={16} aria-hidden="true" />
                      <span>{micButtonText}</span>
                      <Icons name="ChevronDown" size={14} aria-hidden="true" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-72 space-y-3 p-3">
                    <div className="space-y-1">
                      <span className="text-sm font-semibold">マイク入力（複数選択可）</span>
                      <p className="text-xs text-muted">
                        複数チェックするとリアルタイムにミックスして翻訳します。
                      </p>
                    </div>
                    {selectableDevices.length === 0 ? (
                      <div className="flex min-h-11 items-center gap-2.5">
                        <Checkbox
                          id="lt-header-default-mic"
                          checked={useDefaultMic}
                          disabled={hasActivePipeline}
                          onCheckedChange={(checked) => onToggleDefaultMic?.(Boolean(checked))}
                        />
                        <label
                          htmlFor="lt-header-default-mic"
                          className="flex-1 cursor-pointer text-sm"
                        >
                          既定のマイク（開始時に許可）
                        </label>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {selectableDevices.map((device) => {
                          const checkboxId = `lt-header-mic-${device.deviceId}`;
                          const checked = hasActivePipeline
                            ? activeMicSources.some((src) => src.deviceId === device.deviceId)
                            : effectiveMicIds.includes(device.deviceId);
                          return (
                            <div
                              key={device.deviceId}
                              className="flex min-h-11 items-center gap-2.5"
                            >
                              <Checkbox
                                id={checkboxId}
                                checked={checked}
                                onCheckedChange={() => onToggleMicSelection?.(device.deviceId)}
                              />
                              <label
                                htmlFor={checkboxId}
                                className="flex-1 cursor-pointer truncate text-sm"
                              >
                                {device.label}
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </PopoverContent>
                </Popover>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      size="md"
                      className="lt-touch-target gap-1.5"
                      aria-label="他タブ音声を選択"
                      disabled={!tabSupported}
                    >
                      <Icons name="MonitorCheck" size={16} aria-hidden="true" />
                      <span>{tabButtonText}</span>
                      <Icons name="ChevronDown" size={14} aria-hidden="true" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-72 space-y-3 p-3">
                    <div className="space-y-1">
                      <span className="text-sm font-semibold">他タブ音声（複数追加可）</span>
                      <p className="text-xs text-muted">
                        マイクと併用でき、複数タブの同時取り込みも可能です。
                      </p>
                    </div>

                    {(hasActivePipeline ? activeTabSources : stagedTabSources).length > 0 && (
                      <ul className="space-y-1.5" aria-label="選択中のタブ音声一覧">
                        {(hasActivePipeline ? activeTabSources : stagedTabSources).map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm"
                          >
                            <span className="truncate">{item.label}</span>
                            <Button
                              variant="outline"
                              size="sm"
                              className="lt-touch-target shrink-0"
                              aria-label={`${item.label} を外す`}
                              onClick={() =>
                                hasActivePipeline
                                  ? onRemoveLiveSource?.(item.id)
                                  : onRemoveStagedTabSource?.(item.id)
                              }
                            >
                              外す
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      fullWidth
                      className="lt-touch-target gap-1.5"
                      onClick={() =>
                        hasActivePipeline ? onAddLiveTabSource?.() : onStageTabSource?.()
                      }
                    >
                      <Icons name="MonitorCheck" size={14} aria-hidden="true" />
                      タブを選択して追加
                    </Button>

                    {!hasActivePipeline && stagedTabSources.length === 0 && (
                      <div className="flex min-h-11 items-center gap-2.5 border-t border-border pt-2">
                        <Checkbox
                          id="lt-header-tab-on-start"
                          checked={captureTabOnStart}
                          onCheckedChange={(checked) =>
                            onCaptureTabOnStartChange?.(Boolean(checked))
                          }
                        />
                        <label
                          htmlFor="lt-header-tab-on-start"
                          className="flex-1 cursor-pointer text-xs text-muted"
                        >
                          開始時にタブ選択ダイアログを開く
                        </label>
                      </div>
                    )}
                  </PopoverContent>
                </Popover>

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
