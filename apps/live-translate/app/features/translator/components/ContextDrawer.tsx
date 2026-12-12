import {
  Alert,
  Badge,
  Button,
  FormField,
  Icons,
  Inline,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Textarea,
} from "@gdgjp/design-system";
import type { ContextPreset } from "~/features/subtitles/types";
import type { ContextPresetValidation } from "~/features/translation/context";

export interface ContextDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preset: ContextPreset;
  validation: ContextPresetValidation;
  isRunning: boolean;
  isApplied: boolean;
  hasUnappliedChanges: boolean;
  onUpdatePreset: (patch: Partial<ContextPreset>) => void;
  onClearPreset: () => void;
  onApplyAndReconnect: () => void;
}

function getContextStatusBadge(
  validation: ContextPresetValidation,
  isRunning: boolean,
  isApplied: boolean,
  hasUnappliedChanges: boolean,
): { label: string; tone: "danger" | "info" | "warning" | "neutral" } | null {
  if (validation.isOverLimit) {
    return { label: "文字数超過", tone: "danger" };
  }
  if (isApplied && !hasUnappliedChanges) {
    return { label: "セッションに適用中", tone: "info" };
  }
  if (isRunning && hasUnappliedChanges) {
    return { label: "未適用の変更あり", tone: "warning" };
  }
  if (validation.hasContent) {
    return { label: "次回開始時に適用", tone: "neutral" };
  }
  return null;
}

export function ContextDrawer({
  open,
  onOpenChange,
  preset,
  validation,
  isRunning,
  isApplied,
  hasUnappliedChanges,
  onUpdatePreset,
  onClearPreset,
  onApplyAndReconnect,
}: ContextDrawerProps) {
  const statusBadge = getContextStatusBadge(validation, isRunning, isApplied, hasUnappliedChanges);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="lt-context-sheet flex flex-col gap-4 overflow-y-auto">
        <div className="space-y-1.5 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle>登壇背景・専門用語設定</SheetTitle>
            {statusBadge && <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>}
          </div>
          <SheetDescription>
            登壇の背景説明や固有名詞・対訳メモを設定すると、翻訳セッション開始時の{" "}
            <code>systemInstruction</code>{" "}
            と用語バイアスに反映されます。下書きはブラウザに自動保存されます。
          </SheetDescription>
        </div>

        {validation.isOverLimit && (
          <Alert tone="danger" title="文字数上限を超えています">
            {`事前コンテキストが上限を ${validation.overByChars.toLocaleString()} 文字超えています。翻訳開始・適用を行うには内容を短くしてください。`}
          </Alert>
        )}

        <div className="space-y-4">
          <FormField label="登壇タイトル">
            <Input
              value={preset.talkTitle}
              onChange={(event) => onUpdatePreset({ talkTitle: event.target.value })}
              placeholder="例: Cloudflare Workers で作る低遅延リアルタイム基盤"
            />
          </FormField>

          <FormField label="技術的背景・トピック説明">
            <Textarea
              rows={5}
              value={preset.topicSummary}
              onChange={(event) => onUpdatePreset({ topicSummary: event.target.value })}
              placeholder="例: GDG Japan DevFest の登壇。エッジコンピューティング、WebSocket、AudioWorklet を用いた低遅延字幕システムについて解説します。"
            />
          </FormField>

          <FormField
            label="専門用語・固有名詞メモ"
            description="1行1語、または「用語 = 訳語・説明」形式で入力すると認識バイアスにも利用されます。"
          >
            <Textarea
              rows={6}
              value={preset.glossaryText}
              onChange={(event) => onUpdatePreset({ glossaryText: event.target.value })}
              placeholder={
                "Durable Objects = 状態付きエッジ実行環境\nWrangler = Cloudflare CLI\nGDG Japan"
              }
            />
          </FormField>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
          <span
            className={
              validation.isOverLimit
                ? "font-semibold text-danger tabular-nums"
                : "text-muted tabular-nums"
            }
          >
            {validation.charCount.toLocaleString()} / {validation.maxChars.toLocaleString()} 文字
          </span>
          <span className="text-xs text-muted">
            {validation.customVocabulary.length > 0
              ? `認識バイアス抽出: ${validation.customVocabulary.length} 語`
              : "セッション開始時のみ反映（稼働中の変更は再接続が必要）"}
          </span>
        </div>

        <Inline className="items-center justify-between pt-1">
          <Inline className="items-center">
            {isRunning && (
              <Button
                variant="secondary"
                className="lt-touch-target"
                disabled={!hasUnappliedChanges || validation.isOverLimit}
                onClick={onApplyAndReconnect}
              >
                <Icons name="RefreshCw" size={16} aria-hidden="true" />
                変更を適用して再接続
              </Button>
            )}
            <Button
              variant="outline"
              className="lt-touch-target"
              onClick={() => onOpenChange(false)}
            >
              閉じる
            </Button>
          </Inline>
          <Button
            variant="ghost"
            className="lt-touch-target"
            disabled={!validation.hasContent}
            onClick={onClearPreset}
          >
            クリア
          </Button>
        </Inline>
      </SheetContent>
    </Sheet>
  );
}
