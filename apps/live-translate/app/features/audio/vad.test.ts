import { describe, expect, it } from "vitest";
import { DEFAULT_VAD_SETTINGS } from "~/features/subtitles/types";
import { VadGate } from "./vad";

describe("VadGate", () => {
  it("keeps pre-roll chunks during silence and flushes them before current chunk on voice onset", () => {
    const vad = new VadGate({
      ...DEFAULT_VAD_SETTINGS,
      threshold: 0.05,
      silenceHoldMs: 2500,
      preRollChunks: 3,
    });

    expect(vad.processChunk("s1", 0.01, 100)).toEqual({
      chunksToSend: [],
      sendAudioStreamEnd: false,
      isSpeaking: false,
      shouldAutoPause: false,
    });
    vad.processChunk("s2", 0.02, 200);
    vad.processChunk("s3", 0.01, 300);
    vad.processChunk("s4", 0.02, 400);

    const onset = vad.processChunk("v1", 0.08, 500);
    expect(onset).toEqual({
      chunksToSend: ["s2", "s3", "s4", "v1"],
      sendAudioStreamEnd: false,
      isSpeaking: true,
      shouldAutoPause: false,
    });
  });

  it("holds gate open during silenceHoldMs and emits audioStreamEnd once silence exceeds threshold", () => {
    const vad = new VadGate({
      ...DEFAULT_VAD_SETTINGS,
      threshold: 0.05,
      silenceHoldMs: 2500,
      preRollChunks: 2,
    });

    vad.processChunk("v1", 0.1, 1000);
    const held = vad.processChunk("quiet-hold", 0.01, 3400);
    expect(held).toEqual({
      chunksToSend: ["quiet-hold"],
      sendAudioStreamEnd: false,
      isSpeaking: true,
      shouldAutoPause: false,
    });

    const ended = vad.processChunk("quiet-end", 0.01, 3501);
    expect(ended).toEqual({
      chunksToSend: [],
      sendAudioStreamEnd: true,
      isSpeaking: false,
      shouldAutoPause: false,
    });

    const steadySilence = vad.processChunk("quiet-after", 0.01, 4000);
    expect(steadySilence).toEqual({
      chunksToSend: [],
      sendAudioStreamEnd: false,
      isSpeaking: false,
      shouldAutoPause: false,
    });
  });

  it("emits shouldAutoPause once after autoPauseMinutes of continuous silence", () => {
    const vad = new VadGate({
      ...DEFAULT_VAD_SETTINGS,
      threshold: 0.05,
      silenceHoldMs: 1000,
      preRollChunks: 2,
      autoPauseMinutes: 3,
    });

    vad.processChunk("v1", 0.2, 0);
    vad.processChunk("q1", 0.01, 2000);
    expect(vad.processChunk("q2", 0.01, 179_999).shouldAutoPause).toBe(false);
    expect(vad.processChunk("q3", 0.01, 180_000).shouldAutoPause).toBe(true);
    expect(vad.processChunk("q4", 0.01, 185_000).shouldAutoPause).toBe(false);

    vad.processChunk("v2", 0.2, 186_000);
    vad.processChunk("q5", 0.01, 188_000);
    expect(vad.processChunk("q6", 0.01, 366_000).shouldAutoPause).toBe(true);
  });

  it("forwards every chunk immediately when VAD gating is disabled", () => {
    const vad = new VadGate({
      ...DEFAULT_VAD_SETTINGS,
      enabled: false,
      threshold: 0.5,
      preRollChunks: 3,
    });

    expect(vad.processChunk("c1", 0.0, 100)).toEqual({
      chunksToSend: ["c1"],
      sendAudioStreamEnd: false,
      isSpeaking: true,
      shouldAutoPause: false,
    });
    expect(vad.getRecentChunks()).toEqual(["c1"]);
  });
});
