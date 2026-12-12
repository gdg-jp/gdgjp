import {
  Badge,
  Button,
  IconButton,
  Icons,
  Inline,
  SliderRange,
  SliderRoot,
  SliderThumb,
  SliderTrack,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from "@gdgjp/design-system";
import {
  type BidirectionalSettings,
  type DisplayFilterMode,
  type DisplaySettings,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
  type SubtitleLayoutMode,
} from "~/features/subtitles/types";
import { getLanguageLabel } from "~/features/translation/languages";

export interface DisplayControlBarProps {
  settings: DisplaySettings;
  targetLanguageCode: string;
  bidirectional?: BidirectionalSettings;
  onUpdateSettings: (patch: Partial<DisplaySettings>) => void;
  onClearSubtitles: () => void;
  hasSubtitles: boolean;
  onOpenContextDrawer?: () => void;
  onOpenDisplayWindow?: () => void;
  hasContextContent?: boolean;
  contextOverLimit?: boolean;
  hasUnappliedContextChanges?: boolean;
}

const FONT_STEP_PX = 4;

function normalizeFilterMode(
  filterMode: DisplayFilterMode,
  targetLanguageCode: string,
  isBidirectional: boolean,
): "both" | "target-only" | "source-only" | "lang-a-only" | "lang-b-only" {
  if (isBidirectional) {
    if (filterMode === "lang-a-only" || filterMode === "lang-b-only") {
      return filterMode;
    }
    if (filterMode === "target-only") return "lang-a-only";
    if (filterMode === "source-only") return "lang-b-only";
    return "both";
  }
  if (filterMode === "target-only" || filterMode === "lang-a-only") {
    return "target-only";
  }
  if (filterMode === "source-only" || filterMode === "lang-b-only") {
    return "source-only";
  }
  if (filterMode === "ja-only") {
    return targetLanguageCode === "ja" ? "target-only" : "source-only";
  }
  if (filterMode === "en-only") {
    return targetLanguageCode === "en" ? "target-only" : "source-only";
  }
  return "both";
}

export function DisplayControlBar({
  settings,
  targetLanguageCode,
  bidirectional,
  onUpdateSettings,
  onClearSubtitles,
  hasSubtitles,
  onOpenContextDrawer,
  onOpenDisplayWindow,
  hasContextContent = false,
  contextOverLimit = false,
  hasUnappliedContextChanges = false,
}: DisplayControlBarProps) {
  const isBidirectional = bidirectional?.mode === "bidirectional";
  const targetLabel = getLanguageLabel(targetLanguageCode);
  const langALabel = bidirectional ? getLanguageLabel(bidirectional.languageA) : targetLabel;
  const langBLabel = bidirectional ? getLanguageLabel(bidirectional.languageB) : "原文";
  const activeFilterMode = normalizeFilterMode(
    settings.filterMode,
    targetLanguageCode,
    isBidirectional,
  );

  return (
    <section className="lt-control-bar" aria-label="字幕表示設定">
      <div className="lt-controls-inner flex flex-wrap items-center justify-between gap-3">
        <Inline className="items-center">
          <ToggleGroup
            type="single"
            className="lt-toggle-group"
            aria-label="表示言語モード"
            value={activeFilterMode}
            onValueChange={(value) => {
              if (value) {
                onUpdateSettings({ filterMode: value as DisplayFilterMode });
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

          <ToggleGroup
            type="single"
            className="lt-toggle-group"
            aria-label="字幕レイアウト"
            value={settings.layoutMode}
            onValueChange={(value) => {
              if (value) {
                onUpdateSettings({ layoutMode: value as SubtitleLayoutMode });
              }
            }}
          >
            <ToggleGroupItem value="stacked" className="lt-touch-target px-3">
              上下分割
            </ToggleGroupItem>
            <ToggleGroupItem value="two-column" className="lt-touch-target px-3">
              2カラム
            </ToggleGroupItem>
            <ToggleGroupItem value="compact" className="lt-touch-target px-3">
              直近3行
            </ToggleGroupItem>
          </ToggleGroup>
        </Inline>

        <Inline className="items-center">
          <div className="flex items-center gap-2">
            <IconButton
              variant="outline"
              size="sm"
              className="lt-touch-target"
              aria-label="文字サイズを小さくする"
              disabled={settings.fontSizePx <= MIN_FONT_SIZE_PX}
              onClick={() => onUpdateSettings({ fontSizePx: settings.fontSizePx - FONT_STEP_PX })}
            >
              <Icons name="AArrowDown" size={16} aria-hidden="true" />
            </IconButton>

            <div className="w-32">
              <SliderRoot
                min={MIN_FONT_SIZE_PX}
                max={MAX_FONT_SIZE_PX}
                step={2}
                value={[settings.fontSizePx]}
                onValueChange={(values) => {
                  if (typeof values[0] === "number") {
                    onUpdateSettings({ fontSizePx: values[0] });
                  }
                }}
              >
                <SliderTrack>
                  <SliderRange />
                </SliderTrack>
                <SliderThumb aria-label="文字サイズ" />
              </SliderRoot>
            </div>

            <IconButton
              variant="outline"
              size="sm"
              className="lt-touch-target"
              aria-label="文字サイズを大きくする"
              disabled={settings.fontSizePx >= MAX_FONT_SIZE_PX}
              onClick={() => onUpdateSettings({ fontSizePx: settings.fontSizePx + FONT_STEP_PX })}
            >
              <Icons name="AArrowUp" size={16} aria-hidden="true" />
            </IconButton>

            <span className="w-12 text-right text-sm font-semibold tabular-nums">
              {settings.fontSizePx}px
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Switch
              id="lt-auto-scroll"
              checked={settings.autoScroll}
              onCheckedChange={(checked) => onUpdateSettings({ autoScroll: checked })}
              aria-label="自動スクロール"
            />
            <label htmlFor="lt-auto-scroll" className="text-sm font-medium">
              自動スクロール
            </label>
          </div>

          <Button
            variant="outline"
            size="md"
            className="lt-touch-target"
            disabled={!hasSubtitles}
            onClick={onClearSubtitles}
          >
            <Icons name="Trash2" size={16} aria-hidden="true" />
            履歴をクリア
          </Button>

          {onOpenContextDrawer && (
            <Button
              variant="outline"
              size="md"
              className="lt-touch-target"
              onClick={onOpenContextDrawer}
            >
              <Icons name="FileText" size={16} aria-hidden="true" />
              背景・用語設定
              {contextOverLimit ? (
                <Badge tone="danger">超過</Badge>
              ) : hasUnappliedContextChanges ? (
                <Badge tone="warning">未適用</Badge>
              ) : hasContextContent ? (
                <Badge tone="info">設定済</Badge>
              ) : null}
            </Button>
          )}

          {onOpenDisplayWindow && (
            <Button
              variant="outline"
              size="md"
              className="lt-touch-target"
              onClick={onOpenDisplayWindow}
            >
              <Icons name="ExternalLink" size={16} aria-hidden="true" />
              プロジェクター画面
            </Button>
          )}
        </Inline>
      </div>
    </section>
  );
}
