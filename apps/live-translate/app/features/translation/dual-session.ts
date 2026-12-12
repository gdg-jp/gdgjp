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
  autoPauseOppositeDirection: boolean;
  systemInstruction?: string;
  customVocabulary?: string[];
  callbacks: {
    onStatusChange: (status: ConnectionStatus, detail?: string) => void;
    onTranscription: (event: DualDirectionTranscriptionEvent) => void;
    onActiveDirectionChange: (direction: ActiveTranslationDirection) => void;
    onError: (message: string, kind: "auth" | "rate-limit" | "network") => void;
  };
}

const FLIP_DETECTION_SOURCE_CHARS = 12;

type Direction = "toA" | "toB";

interface DirectionTurn {
  hasTranslation: boolean;
  sourceWithoutTranslation: number;
  pendingSource: string;
}

function createTurn(): DirectionTurn {
  return { hasTranslation: false, sourceWithoutTranslation: 0, pendingSource: "" };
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
    if (!this.options.autoPauseOppositeDirection || this.activeDirection === "both") {
      this.clientToA.sendAudioChunk(base64Pcm);
      this.clientToB.sendAudioChunk(base64Pcm);
      return 2;
    }
    if (this.activeDirection === "toA") {
      this.clientToA.sendAudioChunk(base64Pcm);
    } else {
      this.clientToB.sendAudioChunk(base64Pcm);
    }
    return 1;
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

  onSilence(recentPreRollChunks?: string[]): void {
    if (this.stopped) return;
    this.unlockOppositeDirection(recentPreRollChunks);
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

  private unlockOppositeDirection(recentPreRollChunks?: string[]): void {
    if (this.activeDirection === "both") return;
    const pausedClient = this.activeDirection === "toA" ? this.clientToB : this.clientToA;
    this.setActiveDirection("both");
    this.resetTurns();
    if (recentPreRollChunks && recentPreRollChunks.length > 0) {
      for (const chunk of recentPreRollChunks) {
        pausedClient.sendAudioChunk(chunk);
      }
    }
  }

  private resetTurns(): void {
    this.turns = { toA: createTurn(), toB: createTurn() };
  }

  private handleTranscription(direction: Direction, delta: TranscriptionDelta): void {
    const options = this.options;
    if (this.stopped || !options) return;

    const opposite: Direction = direction === "toA" ? "toB" : "toA";
    const turn = this.turns[direction];
    const hasTranslatedText = Boolean(
      delta.translatedText && delta.translatedText.trim().length > 0,
    );
    const emit = (forwarded: TranscriptionDelta) => {
      options.callbacks.onTranscription({
        delta: forwarded,
        sourceLanguageCode: direction === "toA" ? options.languageB : options.languageA,
        targetLanguageCode: direction === "toA" ? options.languageA : options.languageB,
      });
    };

    if (hasTranslatedText) {
      const bufferedSource = turn.pendingSource;
      turn.hasTranslation = true;
      turn.sourceWithoutTranslation = 0;
      turn.pendingSource = "";
      this.turns[opposite].pendingSource = "";
      if (this.activeDirection !== direction) {
        this.setActiveDirection(direction);
        if (options.autoPauseOppositeDirection) {
          (opposite === "toA" ? this.clientToA : this.clientToB).sendAudioStreamEnd?.();
        }
      }
      const sourceText = `${bufferedSource}${delta.sourceText ?? ""}`;
      emit({ ...delta, sourceText: sourceText.length > 0 ? sourceText : undefined });
    } else if (turn.hasTranslation) {
      if (this.activeDirection === direction) {
        emit(delta);
      }
    } else if (delta.sourceText) {
      turn.pendingSource += delta.sourceText;
      turn.sourceWithoutTranslation += delta.sourceText.trim().length;
    } else if (delta.interimSourceText) {
      turn.sourceWithoutTranslation = Math.max(
        turn.sourceWithoutTranslation,
        delta.interimSourceText.trim().length,
      );
    }

    if (
      this.activeDirection === direction &&
      !turn.hasTranslation &&
      turn.sourceWithoutTranslation >= FLIP_DETECTION_SOURCE_CHARS
    ) {
      this.setActiveDirection("both");
    }

    if (delta.isFinal) {
      this.turns[direction] = createTurn();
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
