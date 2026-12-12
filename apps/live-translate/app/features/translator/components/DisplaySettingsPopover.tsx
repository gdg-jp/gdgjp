import {
  Button,
  IconButton,
  Icons,
  Popover,
  PopoverContent,
  PopoverTrigger,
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

export interface DisplaySettingsPopoverProps {
  settings: DisplaySettings;
  targetLanguageCode: string;
  bidirectional?: BidirectionalSettings;
  onUpdateSettings: (patch: Partial<DisplaySettings>) => void;
  onClearSubtitles: () => void;
  hasSubtitles: boolean;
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

export function DisplaySettingsPopover({
  settings,
  targetLanguageCode,
  bidirectional,
  onUpdateSettings,
  onClearSubtitles,
  hasSubtitles,
}: DisplaySettingsPopoverProps) {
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
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="md" className="lt-touch-target gap-1.5">
          <Icons name="SlidersHorizontal" size={16} aria-hidden="true" />
          表示
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="lt-display-popover space-y-4 p-4">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-muted">表示する言語</span>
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
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-muted">並べ方</span>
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
            <ToggleGroupItem value="two-column" className="lt-touch-target px-3">
              2カラム
            </ToggleGroupItem>
            <ToggleGroupItem value="stacked" className="lt-touch-target px-3">
              上下分割
            </ToggleGroupItem>
            <ToggleGroupItem value="compact" className="lt-touch-target px-3">
              直近3行
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-muted">文字の大きさ</span>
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
            <div className="flex-1">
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
        </div>

        <div className="flex items-center justify-between gap-3">
          <label htmlFor="lt-auto-scroll" className="text-sm font-medium">
            新しい字幕まで自動で送る
          </label>
          <Switch
            id="lt-auto-scroll"
            checked={settings.autoScroll}
            onCheckedChange={(checked) => onUpdateSettings({ autoScroll: checked })}
          />
        </div>

        <Button
          variant="outline"
          size="md"
          fullWidth
          className="lt-touch-target"
          disabled={!hasSubtitles}
          onClick={onClearSubtitles}
        >
          <Icons name="Trash2" size={16} aria-hidden="true" />
          字幕の履歴を消す
        </Button>
      </PopoverContent>
    </Popover>
  );
}
