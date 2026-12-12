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

export class DualDirectionTranslationManager {
  private activeDirection: ActiveTranslationDirection = "both";
  private statusA: ConnectionStatus = "idle";
  private statusB: ConnectionStatus = "idle";
  private detailA: string | undefined;
  private detailB: string | undefined;
  private options: DualDirectionStartOptions | null = null;
  private stopped = true;
  private errorReported = false;
  private turnSourceWithoutTranslationA = 0;
  private turnSourceWithoutTranslationB = 0;
  private turnHasTranslationA = false;
  private turnHasTranslationB = false;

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
    this.turnSourceWithoutTranslationA = 0;
    this.turnSourceWithoutTranslationB = 0;
    this.turnHasTranslationA = false;
    this.turnHasTranslationB = false;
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

  sendAudioChunk(base64Pcm: string): void {
    if (this.stopped || !this.options) return;
    if (!this.options.autoPauseOppositeDirection || this.activeDirection === "both") {
      this.clientToA.sendAudioChunk(base64Pcm);
      this.clientToB.sendAudioChunk(base64Pcm);
      return;
    }
    if (this.activeDirection === "toA") {
      this.clientToA.sendAudioChunk(base64Pcm);
    } else {
      this.clientToB.sendAudioChunk(base64Pcm);
    }
  }

  sendAudioStreamEnd(): void {
    if (this.stopped) return;
    this.clientToA.sendAudioStreamEnd?.();
    this.clientToB.sendAudioStreamEnd?.();
  }

  sendAudioChunkTo(direction: "toA" | "toB", base64Pcm: string): void {
    if (this.stopped) return;
    if (direction === "toA") {
      this.clientToA.sendAudioChunk(base64Pcm);
    } else {
      this.clientToB.sendAudioChunk(base64Pcm);
    }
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
    this.turnSourceWithoutTranslationA = 0;
    this.turnSourceWithoutTranslationB = 0;
    this.turnHasTranslationA = false;
    this.turnHasTranslationB = false;
    if (recentPreRollChunks && recentPreRollChunks.length > 0) {
      for (const chunk of recentPreRollChunks) {
        pausedClient.sendAudioChunk(chunk);
      }
    }
  }

  private handleTranscription(direction: "toA" | "toB", delta: TranscriptionDelta): void {
    if (this.stopped || !this.options) return;

    const hasTranslatedText = Boolean(
      delta.translatedText && delta.translatedText.trim().length > 0,
    );
    const sourceChunk = (delta.sourceText ?? delta.interimSourceText ?? "").trim();

    if (direction === "toA") {
      if (hasTranslatedText) {
        this.turnHasTranslationA = true;
        this.turnSourceWithoutTranslationA = 0;
        if (this.activeDirection !== "toA") {
          this.setActiveDirection("toA");
          if (this.options.autoPauseOppositeDirection) {
            this.clientToB.sendAudioStreamEnd?.();
          }
        }
      } else if (!this.turnHasTranslationA && sourceChunk.length > 0) {
        this.turnSourceWithoutTranslationA += sourceChunk.length;
      }

      if (
        this.activeDirection === "toA" &&
        !this.turnHasTranslationA &&
        this.turnSourceWithoutTranslationA >= FLIP_DETECTION_SOURCE_CHARS
      ) {
        this.setActiveDirection("both");
      }

      const oppositeSideLocked = this.activeDirection === "toB";
      if (!oppositeSideLocked || hasTranslatedText) {
        this.options.callbacks.onTranscription({
          delta,
          sourceLanguageCode: this.options.languageB,
          targetLanguageCode: this.options.languageA,
        });
      }

      if (delta.isFinal) {
        this.turnHasTranslationA = false;
        this.turnSourceWithoutTranslationA = 0;
        if (this.activeDirection === "toA") {
          this.setActiveDirection("both");
        }
      }
      return;
    }

    if (hasTranslatedText) {
      this.turnHasTranslationB = true;
      this.turnSourceWithoutTranslationB = 0;
      if (this.activeDirection !== "toB") {
        this.setActiveDirection("toB");
        if (this.options.autoPauseOppositeDirection) {
          this.clientToA.sendAudioStreamEnd?.();
        }
      }
    } else if (!this.turnHasTranslationB && sourceChunk.length > 0) {
      this.turnSourceWithoutTranslationB += sourceChunk.length;
    }

    if (
      this.activeDirection === "toB" &&
      !this.turnHasTranslationB &&
      this.turnSourceWithoutTranslationB >= FLIP_DETECTION_SOURCE_CHARS
    ) {
      this.setActiveDirection("both");
    }

    const oppositeSideLocked = this.activeDirection === "toA";
    if (!oppositeSideLocked || hasTranslatedText) {
      this.options.callbacks.onTranscription({
        delta,
        sourceLanguageCode: this.options.languageA,
        targetLanguageCode: this.options.languageB,
      });
    }

    if (delta.isFinal) {
      this.turnHasTranslationB = false;
      this.turnSourceWithoutTranslationB = 0;
      if (this.activeDirection === "toB") {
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
