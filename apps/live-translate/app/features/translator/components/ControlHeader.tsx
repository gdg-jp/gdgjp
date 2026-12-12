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
  Switch,
  ThemeToggle,
  ToggleGroup,
  ToggleGroupItem,
} from "@gdgjp/design-system";
import { GdgAccountMenu } from "@gdgjp/gdg-lib/ui";
import type { AudioInputDeviceOption } from "~/features/audio/capture";
import type { AudioSourceType } from "~/features/subtitles/types";
import type { ConnectionStatus } from "~/features/translation/client";
import { SUPPORTED_LANGUAGES } from "~/features/translation/languages";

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
  audioSource: AudioSourceType;
  onAudioSourceChange: (source: AudioSourceType) => void;
  devices: AudioInputDeviceOption[];
  selectedDeviceId: string;
  onSelectedDeviceChange: (deviceId: string) => void;
  targetLanguageCode: string;
  onTargetLanguageChange: (code: string) => void;
  echoTargetLanguage: boolean;
  onEchoTargetLanguageChange: (value: boolean) => void;
  inputLevel: number;
  micSupported: boolean;
  tabSupported: boolean;
  onStart: () => void;
  onStop: () => void;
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
  audioSource,
  onAudioSourceChange,
  devices,
  selectedDeviceId,
  onSelectedDeviceChange,
  targetLanguageCode,
  onTargetLanguageChange,
  echoTargetLanguage,
  onEchoTargetLanguageChange,
  inputLevel,
  micSupported,
  tabSupported,
  onStart,
  onStop,
}: ControlHeaderProps) {
  const statusBadge = getStatusBadgeProps(connectionStatus, statusDetail);
  const levelPercent = Math.round(Math.min(1, Math.max(0, inputLevel)) * 100);
  const selectableDevices = devices.filter((device) => device.deviceId.trim().length > 0);
  const startDisabled = !canOperate || (audioSource === "mic" ? !micSupported : !tabSupported);

  return (
    <header className="lt-header">
      <div className="lt-header-inner space-y-3">
        <div className="lt-header-row">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Icons name="Languages" size={22} aria-hidden="true" />
              <h1 className="text-lg font-semibold">GDG Live Translate</h1>
            </div>
            <Badge tone={statusBadge.tone} aria-live="polite">
              {statusBadge.label}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRunning ? (
              <Button variant="danger" size="lg" className="lt-touch-target" onClick={onStop}>
                <Icons name="MicOff" size={18} aria-hidden="true" />
                翻訳を停止
              </Button>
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
              disabled={isRunning}
            >
              <ToggleGroupItem value="mic" className="lt-touch-target gap-1.5 px-3">
                <Icons name="Mic" size={16} aria-hidden="true" />
                マイク
              </ToggleGroupItem>
              <ToggleGroupItem
                value="tab"
                className="lt-touch-target gap-1.5 px-3"
                disabled={!tabSupported || isRunning}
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
                  disabled={isRunning || selectableDevices.length === 0}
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

            <div className="w-36">
              <Select
                value={targetLanguageCode}
                onValueChange={onTargetLanguageChange}
                disabled={isRunning}
              >
                <SelectTrigger aria-label="翻訳先の言語">
                  <SelectValue placeholder="翻訳先言語" />
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.label}へ翻訳
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Inline>

          <Inline className="items-center">
            <div className="flex items-center gap-2">
              <Switch
                id="lt-echo-target"
                checked={echoTargetLanguage}
                onCheckedChange={onEchoTargetLanguageChange}
                disabled={isRunning}
                aria-label="同一言語もそのまま出力"
              />
              <label htmlFor="lt-echo-target" className="text-sm font-medium">
                同一言語もエコー出力
              </label>
            </div>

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
