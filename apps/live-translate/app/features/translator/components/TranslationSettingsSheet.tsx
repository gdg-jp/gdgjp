import {
  Alert,
  Badge,
  Button,
  FormField,
  Icons,
  Inline,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SliderRange,
  SliderRoot,
  SliderThumb,
  SliderTrack,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from "@gdgjp/design-system";
import { useTransientValue, useValueChange } from "@gdgjp/gdg-lib/react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import {
  type AudienceDisplaySettings,
  type AudioSourceType,
  type BidirectionalSettings,
  MAX_VAD_THRESHOLD,
  MIN_VAD_THRESHOLD,
  type ScreenViewPreset,
  type TranslationMode,
  type VadSettings,
  type ViewerRolePreset,
} from "~/features/subtitles/types";
import { getLanguageLabel } from "~/features/translation/languages";
import type { RoomShareState } from "../use-translator-session";
import { LanguageCombobox } from "./LanguageCombobox";

export type SettingsSheetTab = "vad" | "bidirectional" | "sharing";

export interface TranslationSettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: SettingsSheetTab;
  canOperate: boolean;
  isRunning: boolean;
  hasActivePipeline: boolean;
  audioSource: AudioSourceType;
  micSupported: boolean;
  inputLevel: number;
  vadSettings: VadSettings;
  vadSpeaking: boolean;
  isMonitoringLevel: boolean;
  onUpdateVadSettings: (patch: Partial<VadSettings>) => void;
  onStartLevelMonitor: () => void;
  onStopLevelMonitor: () => void;
  echoTargetLanguage: boolean;
  onEchoTargetLanguageChange: (value: boolean) => void;
  bidirectional: BidirectionalSettings;
  onUpdateBidirectionalSettings: (patch: Partial<BidirectionalSettings>) => void;
  audienceDisplay: AudienceDisplaySettings;
  onUpdateAudienceDisplaySettings: (patch: Partial<AudienceDisplaySettings>) => void;
  roomShare: RoomShareState;
  onStartRoomShare: () => void;
  onStopRoomShare: () => void;
}

export function TranslationSettingsSheet({
  open,
  onOpenChange,
  initialTab = "vad",
  canOperate,
  isRunning,
  hasActivePipeline,
  audioSource,
  micSupported,
  inputLevel,
  vadSettings,
  vadSpeaking,
  isMonitoringLevel,
  onUpdateVadSettings,
  onStartLevelMonitor,
  onStopLevelMonitor,
  echoTargetLanguage,
  onEchoTargetLanguageChange,
  bidirectional,
  onUpdateBidirectionalSettings,
  audienceDisplay,
  onUpdateAudienceDisplaySettings,
  roomShare,
  onStartRoomShare,
  onStopRoomShare,
}: TranslationSettingsSheetProps) {
  const [activeTab, setActiveTab] = useState<SettingsSheetTab>(initialTab);
  const [copiedTarget, showCopied] = useTransientValue<string>(2000);

  useValueChange(open, () => {
    if (open) {
      setActiveTab(initialTab);
    } else if (isMonitoringLevel) {
      onStopLevelMonitor();
    }
  });

  const levelPercent = Math.round(Math.min(1, Math.max(0, inputLevel)) * 100);
  const thresholdPercent = Math.round(vadSettings.threshold * 100);
  const voiceDetectedNow = inputLevel >= vadSettings.threshold;
  const langALabel = getLanguageLabel(bidirectional.languageA);
  const langBLabel = getLanguageLabel(bidirectional.languageB);

  const handleCopy = async (label: string, url: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(url);
      showCopied(label);
    } catch {}
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="lt-settings-sheet flex flex-col gap-4 overflow-y-auto">
        <div className="space-y-1.5 pr-8">
          <SheetTitle>翻訳・省コスト・配信設定</SheetTitle>
          <SheetDescription>
            無音時のAPI停止感度、Q&A向け双方向翻訳、会場プロジェクターや別端末向けの共有設定を行えます。
          </SheetDescription>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            if (value === "vad" || value === "bidirectional" || value === "sharing") {
              setActiveTab(value);
            }
          }}
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="vad" className="lt-touch-target text-xs sm:text-sm">
              音声・省コスト
            </TabsTrigger>
            <TabsTrigger value="bidirectional" className="lt-touch-target text-xs sm:text-sm">
              双方向・画面
            </TabsTrigger>
            <TabsTrigger value="sharing" className="lt-touch-target text-xs sm:text-sm">
              別端末共有
            </TabsTrigger>
          </TabsList>

          <TabsContent value="vad" className="mt-4 space-y-5">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div className="space-y-0.5">
                <label htmlFor="lt-vad-enabled" className="text-sm font-semibold">
                  無音時に Gemini 送信を停止
                </label>
                <p className="text-xs text-muted">
                  発話がない間の音声送信を止め、プレロール付きで語頭切れを防ぎながら API
                  料金を抑えます。
                </p>
              </div>
              <Switch
                id="lt-vad-enabled"
                checked={vadSettings.enabled}
                onCheckedChange={(checked) => onUpdateVadSettings({ enabled: checked })}
                aria-label="無音時に Gemini 送信を停止"
              />
            </div>

            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold">リアルタイム音量と判定しきい値</span>
                {hasActivePipeline ? (
                  <Badge tone={vadSpeaking ? "success" : "neutral"}>
                    {vadSpeaking ? "音声検知中（送信）" : "無音待機中（停止）"}
                  </Badge>
                ) : isMonitoringLevel ? (
                  <Badge tone={voiceDetectedNow ? "success" : "neutral"}>
                    {voiceDetectedNow ? "しきい値超過（反応）" : "しきい値未満（無音扱い）"}
                  </Badge>
                ) : (
                  <Badge tone="neutral">未計測</Badge>
                )}
              </div>

              <div
                className="lt-vad-meter-track"
                role="meter"
                aria-label="音量感度モニター"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={levelPercent}
              >
                <div
                  className={
                    voiceDetectedNow
                      ? "lt-vad-meter-fill lt-vad-meter-fill--active"
                      : "lt-vad-meter-fill"
                  }
                  style={{ width: `${levelPercent}%` }}
                />
                <div
                  className="lt-vad-threshold-marker"
                  style={{ left: `${thresholdPercent}%` }}
                  aria-hidden="true"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
                <span>現在音量: {levelPercent}%</span>
                <span>しきい値: {thresholdPercent}%（左側ほど敏感・音声を取りこぼしにくい）</span>
              </div>

              {!hasActivePipeline && audioSource === "mic" && micSupported && (
                <div>
                  {isMonitoringLevel ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="lt-touch-target"
                      onClick={onStopLevelMonitor}
                    >
                      <Icons name="MicOff" size={14} aria-hidden="true" />
                      マイク確認を停止
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="lt-touch-target"
                      onClick={onStartLevelMonitor}
                    >
                      <Icons name="Mic" size={14} aria-hidden="true" />
                      マイク音量を確認して調整
                    </Button>
                  )}
                </div>
              )}

              <FormField
                label={`音声検知しきい値（${thresholdPercent}%）`}
                description="声が通っているのに停止する場合はしきい値を下げてください（推奨: 2〜5%）。"
              >
                <SliderRoot
                  min={Math.round(MIN_VAD_THRESHOLD * 100)}
                  max={Math.round(MAX_VAD_THRESHOLD * 100)}
                  step={1}
                  value={[thresholdPercent]}
                  disabled={!vadSettings.enabled}
                  onValueChange={(values) => {
                    if (typeof values[0] === "number") {
                      onUpdateVadSettings({ threshold: values[0] / 100 });
                    }
                  }}
                >
                  <SliderTrack>
                    <SliderRange />
                  </SliderTrack>
                  <SliderThumb aria-label="音声検知しきい値" />
                </SliderRoot>
              </FormField>

              <FormField
                label="無音判定までの余韻時間"
                description="発話の合間（息継ぎ）で送信が切れないよう、無音継続後に停止します。"
              >
                <Select
                  value={String(vadSettings.silenceHoldMs)}
                  onValueChange={(value) => onUpdateVadSettings({ silenceHoldMs: Number(value) })}
                  disabled={!vadSettings.enabled}
                >
                  <SelectTrigger aria-label="無音判定までの余韻時間">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1500">1.5 秒（応答優先）</SelectItem>
                    <SelectItem value="2500">2.5 秒（標準・推奨）</SelectItem>
                    <SelectItem value="4000">4.0 秒（取りこぼし防止優先）</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>

              <FormField
                label="長時間無音時の自動一時停止"
                description="休憩時間などの連続無音でセッションを自動休止し、発話再開時に自動復帰します。"
              >
                <Select
                  value={String(vadSettings.autoPauseMinutes)}
                  onValueChange={(value) =>
                    onUpdateVadSettings({ autoPauseMinutes: Number(value) })
                  }
                  disabled={!vadSettings.enabled}
                >
                  <SelectTrigger aria-label="長時間無音時の自動一時停止">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">オフ（手動で停止・一時停止）</SelectItem>
                    <SelectItem value="3">3 分無音で自動一時停止</SelectItem>
                    <SelectItem value="5">5 分無音で自動一時停止</SelectItem>
                    <SelectItem value="10">10 分無音で自動一時停止</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            {bidirectional.mode === "one-way" && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                <div className="space-y-0.5">
                  <label htmlFor="lt-sheet-echo-target" className="text-sm font-semibold">
                    同一言語もエコー出力
                  </label>
                  <p className="text-xs text-muted">
                    話者がすでに翻訳先言語で話しているときも翻訳文欄へ出力します。開始後は変更不可。
                  </p>
                </div>
                <Switch
                  id="lt-sheet-echo-target"
                  checked={echoTargetLanguage}
                  onCheckedChange={onEchoTargetLanguageChange}
                  disabled={hasActivePipeline}
                  aria-label="同一言語もそのまま出力"
                />
              </div>
            )}
          </TabsContent>

          <TabsContent value="bidirectional" className="mt-4 space-y-5">
            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">翻訳モード</span>
                {hasActivePipeline && <Badge tone="neutral">開始中は停止後に変更</Badge>}
              </div>
              <ToggleGroup
                type="single"
                className="lt-toggle-group w-full"
                aria-label="翻訳モード"
                value={bidirectional.mode}
                disabled={hasActivePipeline}
                onValueChange={(value) => {
                  if (value === "one-way" || value === "bidirectional") {
                    onUpdateBidirectionalSettings({ mode: value as TranslationMode });
                  }
                }}
              >
                <ToggleGroupItem value="one-way" className="lt-touch-target flex-1 px-3">
                  単方向（通常登壇）
                </ToggleGroupItem>
                <ToggleGroupItem value="bidirectional" className="lt-touch-target flex-1 px-3">
                  双方向（Q&A）
                </ToggleGroupItem>
              </ToggleGroup>
              <p className="text-xs text-muted">
                双方向（Q&A）では 2
                つの言語セッションを並列維持し、英語が話されたら日本語側へ、日本語が話されたら英語側へ自動で字幕を振り分けます。
              </p>

              {bidirectional.mode === "bidirectional" && (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField label="言語 A（例: 日本語）">
                      <LanguageCombobox
                        value={bidirectional.languageA}
                        onChange={(code) => {
                          if (code === bidirectional.languageB) return;
                          onUpdateBidirectionalSettings({ languageA: code });
                        }}
                        disabled={hasActivePipeline}
                        ariaLabel="双方向 言語A"
                        buttonText={langALabel}
                      />
                    </FormField>
                    <FormField label="言語 B（例: 英語）">
                      <LanguageCombobox
                        value={bidirectional.languageB}
                        onChange={(code) => {
                          if (code === bidirectional.languageA) return;
                          onUpdateBidirectionalSettings({ languageB: code });
                        }}
                        disabled={hasActivePipeline}
                        ariaLabel="双方向 言語B"
                        buttonText={langBLabel}
                      />
                    </FormField>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <label htmlFor="lt-auto-pause-opposite" className="text-sm font-medium">
                        発話中の逆方向セッションを自動休止
                      </label>
                      <p className="text-xs text-muted">
                        一方の言語の翻訳が確定・継続している間は反対方向への音声送信を抑え、余韻後や言語切り替わり時に即座に復帰します。
                      </p>
                    </div>
                    <Switch
                      id="lt-auto-pause-opposite"
                      checked={bidirectional.autoPauseOppositeDirection}
                      onCheckedChange={(checked) =>
                        onUpdateBidirectionalSettings({ autoPauseOppositeDirection: checked })
                      }
                      aria-label="発話中の逆方向セッションを自動休止"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="space-y-0.5">
                <span className="text-sm font-semibold">
                  画面ごとの初期表示（プロジェクター / 参加者 / 登壇者）
                </span>
                <p className="text-xs text-muted">
                  運営画面とは別に、プロジェクターや別端末ビューアーが既定で表示する言語を指定できます。
                </p>
              </div>

              <FormField label="プロジェクター画面（/display および ?mode=projector）">
                <Select
                  value={audienceDisplay.projectorView}
                  onValueChange={(value) =>
                    onUpdateAudienceDisplaySettings({ projectorView: value as ScreenViewPreset })
                  }
                >
                  <SelectTrigger aria-label="プロジェクター画面の表示">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sync">運営画面の設定に同期</SelectItem>
                    <SelectItem value="both">両方表示を固定</SelectItem>
                    <SelectItem value="lang-a">
                      {bidirectional.mode === "bidirectional"
                        ? `${langALabel}のみ固定`
                        : "翻訳先言語のみ固定"}
                    </SelectItem>
                    <SelectItem value="lang-b">
                      {bidirectional.mode === "bidirectional"
                        ? `${langBLabel}のみ固定`
                        : "原文のみ固定"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="参加者向け URL（?mode=attendee）の初期表示">
                <Select
                  value={audienceDisplay.attendeeDefaultView}
                  onValueChange={(value) =>
                    onUpdateAudienceDisplaySettings({
                      attendeeDefaultView: value as ViewerRolePreset,
                    })
                  }
                >
                  <SelectTrigger aria-label="参加者向け初期表示">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="both">両方表示</SelectItem>
                    <SelectItem value="lang-a">
                      {bidirectional.mode === "bidirectional"
                        ? `${langALabel}のみ`
                        : "翻訳先言語のみ"}
                    </SelectItem>
                    <SelectItem value="lang-b">
                      {bidirectional.mode === "bidirectional" ? `${langBLabel}のみ` : "原文のみ"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="登壇者モニター URL（?mode=speaker）の初期表示">
                <Select
                  value={audienceDisplay.speakerDefaultView}
                  onValueChange={(value) =>
                    onUpdateAudienceDisplaySettings({
                      speakerDefaultView: value as ViewerRolePreset,
                    })
                  }
                >
                  <SelectTrigger aria-label="登壇者モニター初期表示">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="both">両方表示</SelectItem>
                    <SelectItem value="lang-a">
                      {bidirectional.mode === "bidirectional"
                        ? `${langALabel}のみ`
                        : "翻訳先言語のみ"}
                    </SelectItem>
                    <SelectItem value="lang-b">
                      {bidirectional.mode === "bidirectional" ? `${langBLabel}のみ` : "原文のみ"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </div>
          </TabsContent>

          <TabsContent value="sharing" className="mt-4 space-y-4">
            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold">別端末リアルタイム配信</span>
                {roomShare.active && (
                  <Badge tone={roomShare.status === "connected" ? "success" : "info"}>
                    閲覧中: {roomShare.viewerCount} 台
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted">
                ログイン不要の閲覧専用 URL と QR
                コードを発行します。参加者のスマートフォン、登壇者手元の確認端末、会場プロジェクター用
                PC からリアルタイムに字幕を閲覧できます。
              </p>

              {roomShare.error && (
                <Alert tone="danger" title="配信ルームエラー">
                  {roomShare.error}
                </Alert>
              )}

              {!roomShare.active ? (
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  className="lt-touch-target"
                  disabled={!canOperate}
                  onClick={onStartRoomShare}
                >
                  <Icons name="Radio" size={16} aria-hidden="true" />
                  別端末共有を開始（URL / QR発行）
                </Button>
              ) : (
                <div className="space-y-4">
                  <Button
                    variant="danger"
                    size="md"
                    fullWidth
                    className="lt-touch-target"
                    onClick={onStopRoomShare}
                  >
                    <Icons name="X" size={16} aria-hidden="true" />
                    別端末共有を終了
                  </Button>

                  {roomShare.watchUrl && (
                    <div className="flex flex-col items-center gap-2 rounded-lg border border-border p-3">
                      <span className="text-xs font-semibold text-muted">
                        参加者読み取り用 QR コード
                      </span>
                      <div className="lt-qr-box">
                        <QRCodeSVG
                          value={roomShare.watchUrl}
                          size={144}
                          bgColor="transparent"
                          fgColor="currentColor"
                        />
                      </div>
                    </div>
                  )}

                  {[
                    { key: "attendee", label: "参加者向け URL", url: roomShare.watchUrl },
                    { key: "speaker", label: "登壇者モニター URL", url: roomShare.speakerUrl },
                    {
                      key: "projector",
                      label: "会場プロジェクター URL",
                      url: roomShare.projectorUrl,
                    },
                  ]
                    .filter((item) => item.url.length > 0)
                    .map((item) => (
                      <div key={item.key} className="space-y-1.5">
                        <label
                          htmlFor={`lt-share-url-${item.key}`}
                          className="text-xs font-semibold text-muted"
                        >
                          {item.label}
                        </label>
                        <div className="flex items-center gap-2">
                          <Input
                            id={`lt-share-url-${item.key}`}
                            value={item.url}
                            readOnly
                            className="font-mono text-xs"
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            className="lt-touch-target shrink-0"
                            aria-label={`${item.label}をコピー`}
                            onClick={() => {
                              void handleCopy(item.key, item.url);
                            }}
                          >
                            {copiedTarget === item.key ? "コピー済" : "コピー"}
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>

        <Inline className="justify-end border-t border-border pt-3">
          <Button variant="outline" className="lt-touch-target" onClick={() => onOpenChange(false)}>
            閉じる
          </Button>
        </Inline>
      </SheetContent>
    </Sheet>
  );
}
