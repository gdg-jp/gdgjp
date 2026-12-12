import type { VadSettings } from "~/features/subtitles/types";

export interface VadProcessResult {
  chunksToSend: string[];
  sendAudioStreamEnd: boolean;
  isSpeaking: boolean;
  shouldAutoPause: boolean;
}

export class VadGate {
  private settings: VadSettings;
  private preRollBuffer: string[] = [];
  private recentBuffer: string[] = [];
  private speaking = false;
  private lastSpeechAt: number | null = null;
  private autoPauseEmitted = false;

  constructor(settings: VadSettings) {
    this.settings = { ...settings };
  }

  updateSettings(next: VadSettings): void {
    this.settings = { ...next };
    this.trimBuffers();
  }

  reset(): void {
    this.preRollBuffer = [];
    this.recentBuffer = [];
    this.speaking = false;
    this.lastSpeechAt = null;
    this.autoPauseEmitted = false;
  }

  getRecentChunks(): string[] {
    return [...this.recentBuffer];
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  processChunk(base64Pcm: string, rmsLevel: number, nowMs: number = Date.now()): VadProcessResult {
    this.pushRecent(base64Pcm);

    if (!this.settings.enabled) {
      this.speaking = true;
      this.lastSpeechAt = nowMs;
      this.autoPauseEmitted = false;
      this.preRollBuffer = [];
      return {
        chunksToSend: [base64Pcm],
        sendAudioStreamEnd: false,
        isSpeaking: true,
        shouldAutoPause: false,
      };
    }

    if (this.lastSpeechAt === null) {
      this.lastSpeechAt = nowMs;
    }

    const detectedVoice = rmsLevel >= this.settings.threshold;

    if (detectedVoice) {
      this.lastSpeechAt = nowMs;
      this.autoPauseEmitted = false;

      if (!this.speaking) {
        this.speaking = true;
        const flushed = this.preRollBuffer;
        this.preRollBuffer = [];
        return {
          chunksToSend: [...flushed, base64Pcm],
          sendAudioStreamEnd: false,
          isSpeaking: true,
          shouldAutoPause: false,
        };
      }

      return {
        chunksToSend: [base64Pcm],
        sendAudioStreamEnd: false,
        isSpeaking: true,
        shouldAutoPause: false,
      };
    }

    if (this.speaking) {
      if (nowMs - this.lastSpeechAt <= this.settings.silenceHoldMs) {
        return {
          chunksToSend: [base64Pcm],
          sendAudioStreamEnd: false,
          isSpeaking: true,
          shouldAutoPause: false,
        };
      }

      this.speaking = false;
      this.pushPreRoll(base64Pcm);
      const shouldAutoPause = this.checkAutoPause(nowMs);
      return {
        chunksToSend: [],
        sendAudioStreamEnd: true,
        isSpeaking: false,
        shouldAutoPause,
      };
    }

    this.pushPreRoll(base64Pcm);
    const shouldAutoPause = this.checkAutoPause(nowMs);
    return {
      chunksToSend: [],
      sendAudioStreamEnd: false,
      isSpeaking: false,
      shouldAutoPause,
    };
  }

  private checkAutoPause(nowMs: number): boolean {
    if (
      this.settings.autoPauseMinutes <= 0 ||
      this.autoPauseEmitted ||
      this.lastSpeechAt === null
    ) {
      return false;
    }
    const thresholdMs = this.settings.autoPauseMinutes * 60_000;
    if (nowMs - this.lastSpeechAt >= thresholdMs) {
      this.autoPauseEmitted = true;
      return true;
    }
    return false;
  }

  private pushPreRoll(chunk: string): void {
    const limit = Math.max(0, this.settings.preRollChunks);
    if (limit === 0) {
      this.preRollBuffer = [];
      return;
    }
    this.preRollBuffer.push(chunk);
    if (this.preRollBuffer.length > limit) {
      this.preRollBuffer.splice(0, this.preRollBuffer.length - limit);
    }
  }

  private pushRecent(chunk: string): void {
    const limit = Math.max(0, this.settings.preRollChunks);
    if (limit === 0) {
      this.recentBuffer = [];
      return;
    }
    this.recentBuffer.push(chunk);
    if (this.recentBuffer.length > limit) {
      this.recentBuffer.splice(0, this.recentBuffer.length - limit);
    }
  }

  private trimBuffers(): void {
    const limit = Math.max(0, this.settings.preRollChunks);
    if (limit === 0) {
      this.preRollBuffer = [];
      this.recentBuffer = [];
      return;
    }
    if (this.preRollBuffer.length > limit) {
      this.preRollBuffer.splice(0, this.preRollBuffer.length - limit);
    }
    if (this.recentBuffer.length > limit) {
      this.recentBuffer.splice(0, this.recentBuffer.length - limit);
    }
  }
}
