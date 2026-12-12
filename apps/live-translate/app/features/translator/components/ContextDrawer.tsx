import {
  Alert,
  Badge,
  Button,
  FormField,
  IconButton,
  Icons,
  Inline,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Textarea,
} from "@gdgjp/design-system";
import { type KeyboardEvent, useState } from "react";
import type { ContextPreset } from "~/features/subtitles/types";
import type { ContextPresetValidation } from "~/features/translation/context";
import {
  type Glossary,
  MAX_GLOSSARY_PAIRS,
  MAX_GLOSSARY_TERMS,
  addGlossaryPair,
  addGlossaryTerm,
  parseGlossary,
  serializeGlossary,
} from "~/features/translation/glossary";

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
    return { label: "翻訳に反映中", tone: "info" };
  }
  if (isRunning && hasUnappliedChanges) {
    return { label: "まだ反映していない変更あり", tone: "warning" };
  }
  if (validation.hasContent) {
    return { label: "次に開始したときに反映", tone: "neutral" };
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
  const glossary = parseGlossary(preset.glossaryText);
  const [termDraft, setTermDraft] = useState("");
  const [pairSourceDraft, setPairSourceDraft] = useState("");
  const [pairTargetDraft, setPairTargetDraft] = useState("");

  const updateGlossary = (next: Glossary) => {
    onUpdatePreset({ glossaryText: serializeGlossary(next) });
  };

  const commitTerm = () => {
    updateGlossary(addGlossaryTerm(glossary, termDraft));
    setTermDraft("");
  };

  const commitPair = () => {
    if (pairSourceDraft.trim().length === 0 || pairTargetDraft.trim().length === 0) return;
    updateGlossary(addGlossaryPair(glossary, { source: pairSourceDraft, target: pairTargetDraft }));
    setPairSourceDraft("");
    setPairTargetDraft("");
  };

  const handleTermKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      commitTerm();
    }
  };

  const handlePairKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      commitPair();
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="lt-context-sheet flex flex-col gap-4 overflow-y-auto">
        <div className="space-y-1.5 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle>用語・概要</SheetTitle>
            {statusBadge && <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>}
          </div>
          <SheetDescription>
            話の内容と、聞き取ってほしい名前や専門用語を入れておくと、翻訳が正確になります。翻訳を始めるときに反映されます。入力内容はこのブラウザに保存されます。
          </SheetDescription>
        </div>

        {validation.isOverLimit && (
          <Alert tone="danger" title="文字数上限を超えています">
            {`上限を ${validation.overByChars.toLocaleString()} 文字超えています。翻訳を始めるには内容を短くしてください。`}
          </Alert>
        )}

        <div className="space-y-4">
          <FormField label="タイトル">
            <Input
              value={preset.talkTitle}
              onChange={(event) => onUpdatePreset({ talkTitle: event.target.value })}
              placeholder="例: Cloudflare Workers で作る低遅延リアルタイム基盤"
            />
          </FormField>

          <FormField label="話の内容">
            <Textarea
              rows={5}
              value={preset.topicSummary}
              onChange={(event) => onUpdatePreset({ topicSummary: event.target.value })}
              placeholder="例: GDG Japan DevFest の登壇。エッジコンピューティング、WebSocket、AudioWorklet を用いた低遅延字幕システムについて解説します。"
            />
          </FormField>

          <div className="space-y-2">
            <FormField
              label="名前・専門用語"
              description={`Enter で追加します（${glossary.terms.length} / ${MAX_GLOSSARY_TERMS}）。人名、製品名、略語などを入れてください。`}
            >
              <Input
                value={termDraft}
                onChange={(event) => setTermDraft(event.target.value)}
                onKeyDown={handleTermKeyDown}
                disabled={glossary.terms.length >= MAX_GLOSSARY_TERMS}
                placeholder="例: Gemini、DevFest、Cloudflare Workers"
              />
            </FormField>
            {glossary.terms.length > 0 && (
              <ul className="lt-glossary-chips" aria-label="登録した名前・専門用語">
                {glossary.terms.map((term) => (
                  <li key={term} className="lt-glossary-chip">
                    <span>{term}</span>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label={`${term} を削除`}
                      onClick={() =>
                        updateGlossary({
                          ...glossary,
                          terms: glossary.terms.filter((item) => item !== term),
                        })
                      }
                    >
                      <Icons name="X" size={14} aria-hidden="true" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <span className="text-sm font-semibold">訳し方の指定</span>
            <p className="text-xs text-muted">
              決まった訳にしたい言葉を登録します（{glossary.pairs.length} / {MAX_GLOSSARY_PAIRS}）。
            </p>
            <div className="lt-glossary-pair-form">
              <Input
                aria-label="元の言葉"
                value={pairSourceDraft}
                onChange={(event) => setPairSourceDraft(event.target.value)}
                onKeyDown={handlePairKeyDown}
                placeholder="例: Durable Objects"
              />
              <Icons name="ArrowRight" size={16} aria-hidden="true" />
              <Input
                aria-label="訳"
                value={pairTargetDraft}
                onChange={(event) => setPairTargetDraft(event.target.value)}
                onKeyDown={handlePairKeyDown}
                placeholder="例: デュラブル オブジェクト"
              />
              <Button
                variant="outline"
                size="sm"
                className="lt-touch-target"
                disabled={
                  pairSourceDraft.trim().length === 0 || pairTargetDraft.trim().length === 0
                }
                onClick={commitPair}
              >
                追加
              </Button>
            </div>
            {glossary.pairs.length > 0 && (
              <ul className="space-y-1" aria-label="訳し方の指定一覧">
                {glossary.pairs.map((pair) => (
                  <li key={pair.source} className="lt-glossary-pair">
                    <span className="truncate">{pair.source}</span>
                    <Icons name="ArrowRight" size={14} aria-hidden="true" />
                    <span className="truncate">{pair.target}</span>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label={`${pair.source} の訳を削除`}
                      onClick={() =>
                        updateGlossary({
                          ...glossary,
                          pairs: glossary.pairs.filter((item) => item.source !== pair.source),
                        })
                      }
                    >
                      <Icons name="X" size={14} aria-hidden="true" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
              ? `聞き取りのヒント: ${validation.customVocabulary.length} 語`
              : "翻訳中に変えたときは「変更を反映」を押してください"}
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
                変更を反映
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
