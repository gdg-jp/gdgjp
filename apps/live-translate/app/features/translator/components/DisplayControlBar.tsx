import {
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
  type DisplayFilterMode,
  type DisplaySettings,
  MAX_FONT_SIZE_PX,
  MIN_FONT_SIZE_PX,
  type SubtitleLayoutMode,
} from "~/features/subtitles/types";

export interface DisplayControlBarProps {
  settings: DisplaySettings;
  onUpdateSettings: (patch: Partial<DisplaySettings>) => void;
  onClearSubtitles: () => void;
  hasSubtitles: boolean;
}

const FONT_STEP_PX = 4;

export function DisplayControlBar({
  settings,
  onUpdateSettings,
  onClearSubtitles,
  hasSubtitles,
}: DisplayControlBarProps) {
  return (
    <section className="lt-control-bar" aria-label="字幕表示設定">
      <div className="lt-controls-inner flex flex-wrap items-center justify-between gap-3">
        <Inline className="items-center">
          <ToggleGroup
            type="single"
            className="lt-toggle-group"
            aria-label="表示言語モード"
            value={settings.filterMode}
            onValueChange={(value) => {
              if (value) {
                onUpdateSettings({ filterMode: value as DisplayFilterMode });
              }
            }}
          >
            <ToggleGroupItem value="both" className="lt-touch-target px-3">
              両方表示
            </ToggleGroupItem>
            <ToggleGroupItem value="ja-only" className="lt-touch-target px-3">
              日本語のみ
            </ToggleGroupItem>
            <ToggleGroupItem value="en-only" className="lt-touch-target px-3">
              英語のみ
            </ToggleGroupItem>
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
              上下ペア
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
        </Inline>
      </div>
    </section>
  );
}
