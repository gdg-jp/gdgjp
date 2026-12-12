import { describe, expect, it } from "vitest";
import { calculateRmsLevel, downsampleTo16k, float32ToInt16Pcm, pcmBufferToBase64 } from "./pcm";

describe("audio pcm utilities", () => {
  it("converts normalized float samples into clamped 16-bit signed PCM", () => {
    const pcm = float32ToInt16Pcm(new Float32Array([-1.5, -1, 0, 0.5, 1, 1.5]));
    expect(Array.from(pcm)).toEqual([-32768, -32768, 0, 16384, 32767, 32767]);
  });

  it("downsamples 48kHz audio to 16kHz preserving approximate length and signal", () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i += 1) {
      input[i] = Math.sin((2 * Math.PI * i) / 48);
    }
    const output = downsampleTo16k(input, 48000, 16000);
    expect(output.length).toBe(160);
    expect(Math.abs(output[4] - input[12])).toBeLessThan(0.01);
  });

  it("returns original samples when already at target sample rate", () => {
    const input = new Float32Array([0.1, -0.2, 0.3]);
    expect(downsampleTo16k(input, 16000, 16000)).toBe(input);
  });

  it("calculates clamped RMS level between 0 and 1", () => {
    expect(calculateRmsLevel(new Float32Array(0))).toBe(0);
    expect(calculateRmsLevel(new Float32Array([0, 0, 0]))).toBe(0);
    expect(calculateRmsLevel(new Float32Array([1, 1, 1]))).toBe(1);
    const moderate = calculateRmsLevel(new Float32Array([0.1, -0.1, 0.1, -0.1]));
    expect(moderate).toBeGreaterThan(0.3);
    expect(moderate).toBeLessThanOrEqual(0.5);
  });

  it("encodes Int16 PCM buffer to base64", () => {
    const pcm = new Int16Array([0, 256]);
    const encoded = pcmBufferToBase64(pcm.buffer);
    const decoded = Buffer.from(encoded, "base64");
    expect(Array.from(decoded)).toEqual([0, 0, 0, 1]);
  });
});
