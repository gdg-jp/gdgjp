import type { ConnectionStatus, TranscriptionDelta, TranslationClient } from "./client";

export type ActiveTranslationDirection = "both" | "toA" | "toB";

export interface DualDirectionTranscriptionEvent {
  delta: TranscriptionDelta;
  sourceLanguageCode: string;
  targetLanguageCode: string;
}

export interface DualDirectionStartOptions {
  languageA: string;
  languageB: string;
  routing: "shared" | "split";
  systemInstruction?: string;
  customVocabulary?: string[];
  callbacks: {
    onStatusChange: (status: ConnectionStatus, detail?: string) => void;
    onTranscription: (event: DualDirectionTranscriptionEvent) => void;
    onActiveDirectionChange: (direction: ActiveTranslationDirection) => void;
    onError: (message: string, kind: "auth" | "rate-limit" | "network") => void;
  };
}

const RECENT_SOURCE_CHARS = 160;
const RECENT_TRANSLATION_CHARS = 40;
const MAX_PENDING_SOURCES = 40;
const ECHO_MIN_CHARS = 12;
const CJK_LANGUAGE_PATTERN = /^(ja|zh|ko)(-|$)/;
const CJK_TEXT_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

type Direction = "toA" | "toB";

interface DirectionTurn {
  recentSource: string;
  recentTranslation: string;
  pendingSources: string[];
}

function createTurn(): DirectionTurn {
  return { recentSource: "", recentTranslation: "", pendingSources: [] };
}

function normalizeForEcho(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function keepTail(text: string, limit: number): string {
  return text.length > limit ? text.slice(-limit) : text;
}

export function isEchoOfSource(
  recentTranslation: string,
  translatedText: string,
  recentSources: string[],
): boolean {
  const delta = normalizeForEcho(translatedText);
  if (delta.length === 0) return false;
  const joined = normalizeForEcho(recentTranslation + translatedText);
  const probe = joined.slice(-Math.max(ECHO_MIN_CHARS, delta.length));
  if (probe.length < ECHO_MIN_CHARS) return false;
  return recentSources.some((source) => normalizeForEcho(source).includes(probe));
}

export function sourceMatchesLanguage(text: string, languageCode: string): boolean {
  const hasCjk = CJK_TEXT_PATTERN.test(text);
  if (CJK_LANGUAGE_PATTERN.test(languageCode)) {
    return hasCjk || normalizeForEcho(text).length < 3;
  }
  return !hasCjk;
}

export class DualDirectionTranslationManager {
  private activeDirection: ActiveTranslationDirection = "both";
  private statusA: ConnectionStatus = "idle";
  private statusB: ConnectionStatus = "idle";
  private detailA: string | undefined;
  private detailB: string | undefined;
  private options: DualDirectionStartOptions | null = null;
  private stopped = true;
  private errorReported = false;
  private turns: Record<Direction, DirectionTurn> = { toA: createTurn(), toB: createTurn() };

  constructor(
    private readonly clientToA: TranslationClient,
    private readonly clientToB: TranslationClient,
  ) {}

  getActiveDirection(): ActiveTranslationDirection {
    return this.activeDirection;
  }

  async start(options: DualDirectionStartOptions): Promise<void> {
    this.stop();
    this.stopped = false;
    this.errorReported = false;
    this.options = options;
    this.statusA = "connecting";
    this.statusB = "connecting";
    this.detailA = undefined;
    this.detailB = undefined;
    this.resetTurns();
    this.setActiveDirection("both");
    this.emitCombinedStatus();

    const startA = this.clientToA.start({
      targetLanguageCode: options.languageA,
      echoTargetLanguage: false,
      systemInstruction: options.systemInstruction,
      customVocabulary: options.customVocabulary,
      callbacks: {
        onStatusChange: (status, detail) => {
          if (this.stopped) return;
          this.statusA = status;
          this.detailA = detail;
          this.emitCombinedStatus();
        },
        onTranscription: (delta) => this.handleTranscription("toA", delta),
        onError: (message, kind) => this.handleClientError("toA", message, kind),
      },
    });

    const startB = this.clientToB.start({
      targetLanguageCode: options.languageB,
      echoTargetLanguage: false,
      systemInstruction: options.systemInstruction,
      customVocabulary: options.customVocabulary,
      callbacks: {
        onStatusChange: (status, detail) => {
          if (this.stopped) return;
          this.statusB = status;
          this.detailB = detail;
          this.emitCombinedStatus();
        },
        onTranscription: (delta) => this.handleTranscription("toB", delta),
        onError: (message, kind) => this.handleClientError("toB", message, kind),
      },
    });

    await Promise.all([startA, startB]);
  }

  sendAudioChunk(base64Pcm: string): number {
    if (this.stopped || !this.options) return 0;
    this.clientToA.sendAudioChunk(base64Pcm);
    this.clientToB.sendAudioChunk(base64Pcm);
    return 2;
  }

  sendAudioStreamEnd(): void {
    if (this.stopped) return;
    this.clientToA.sendAudioStreamEnd?.();
    this.clientToB.sendAudioStreamEnd?.();
  }

  sendAudioChunkTo(direction: "toA" | "toB", base64Pcm: string): number {
    if (this.stopped) return 0;
    if (direction === "toA") {
      this.clientToA.sendAudioChunk(base64Pcm);
    } else {
      this.clientToB.sendAudioChunk(base64Pcm);
    }
    return 1;
  }

  sendAudioStreamEndTo(direction: "toA" | "toB"): void {
    if (this.stopped) return;
    if (direction === "toA") {
      this.clientToA.sendAudioStreamEnd?.();
    } else {
      this.clientToB.sendAudioStreamEnd?.();
    }
  }

  stop(): void {
    this.stopped = true;
    this.clientToA.stop();
    this.clientToB.stop();
    this.statusA = "idle";
    this.statusB = "idle";
    this.detailA = undefined;
    this.detailB = undefined;
    this.setActiveDirection("both");
  }

  private setActiveDirection(next: ActiveTranslationDirection): void {
    if (this.activeDirection === next) return;
    this.activeDirection = next;
    this.options?.callbacks.onActiveDirectionChange(next);
  }

  private resetTurns(): void {
    this.turns = { toA: createTurn(), toB: createTurn() };
  }

  private handleTranscription(direction: Direction, delta: TranscriptionDelta): void {
    const options = this.options;
    if (this.stopped || !options) return;

    const emit = (forwarded: TranscriptionDelta) => {
      options.callbacks.onTranscription({
        delta: forwarded,
        sourceLanguageCode: direction === "toA" ? options.languageB : options.languageA,
        targetLanguageCode: direction === "toA" ? options.languageA : options.languageB,
      });
    };

    if (options.routing === "split") {
      emit(delta);
      return;
    }

    const opposite: Direction = direction === "toA" ? "toB" : "toA";
    const turn = this.turns[direction];
    const sourceLanguageCode = direction === "toA" ? options.languageB : options.languageA;
    if (delta.sourceText) {
      turn.recentSource = keepTail(turn.recentSource + delta.sourceText, RECENT_SOURCE_CHARS);
      turn.pendingSources = [...turn.pendingSources, delta.sourceText].slice(-MAX_PENDING_SOURCES);
    }

    const translatedText = delta.translatedText?.trim() ? delta.translatedText : undefined;
    const isEcho =
      translatedText !== undefined &&
      isEchoOfSource(turn.recentTranslation, translatedText, [
        turn.recentSource,
        this.turns[opposite].recentSource,
      ]);
    if (translatedText !== undefined) {
      turn.recentTranslation = keepTail(
        turn.recentTranslation + translatedText,
        RECENT_TRANSLATION_CHARS,
      );
    }

    const takeSource = () => {
      const sourceText = turn.pendingSources
        .filter((item) => sourceMatchesLanguage(item, sourceLanguageCode))
        .join("");
      turn.pendingSources = [];
      return sourceText.length > 0 ? sourceText : undefined;
    };

    if (translatedText !== undefined && !isEcho) {
      if (this.activeDirection !== direction) {
        this.setActiveDirection(direction);
      }
      this.turns[opposite].pendingSources = [];
      emit({ sourceText: takeSource(), translatedText, isFinal: delta.isFinal });
    } else if (delta.isFinal && this.activeDirection === direction) {
      emit({ sourceText: takeSource(), isFinal: true });
    }

    if (delta.isFinal) {
      turn.pendingSources = [];
      if (this.activeDirection === direction) {
        this.setActiveDirection("both");
      }
    }
  }

  private handleClientError(
    side: "toA" | "toB",
    message: string,
    kind: "auth" | "rate-limit" | "network",
  ): void {
    if (this.stopped || !this.options) return;
    if (side === "toA") {
      this.statusA = "error";
      this.detailA = message;
    } else {
      this.statusB = "error";
      this.detailB = message;
    }
    this.emitCombinedStatus();
    if (this.statusA === "error" && this.statusB === "error" && !this.errorReported) {
      this.errorReported = true;
      this.options.callbacks.onError(message, kind);
    }
  }

  private emitCombinedStatus(): void {
    if (this.stopped || !this.options) return;
    const statuses = [this.statusA, this.statusB];
    if (statuses.includes("connected")) {
      this.options.callbacks.onStatusChange("connected");
      return;
    }
    if (statuses.includes("reconnecting")) {
      this.options.callbacks.onStatusChange("reconnecting", this.detailA ?? this.detailB);
      return;
    }
    if (statuses.includes("connecting")) {
      this.options.callbacks.onStatusChange("connecting");
      return;
    }
    if (statuses.every((status) => status === "error")) {
      this.options.callbacks.onStatusChange("error", this.detailA ?? this.detailB);
      return;
    }
    this.options.callbacks.onStatusChange("idle");
  }
}
