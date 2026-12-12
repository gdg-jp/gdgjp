import { describe, expect, it } from "vitest";
import { base64PcmDurationMs, estimatePaidTierUsd, formatDuration } from "./usage";

function pcmBase64(bytes: number): string {
  return Buffer.alloc(bytes).toString("base64");
}

describe("translation usage", () => {
  it("measures 16 kHz PCM chunks in milliseconds", () => {
    expect(base64PcmDurationMs(pcmBase64(3200))).toBe(100);
    expect(base64PcmDurationMs(pcmBase64(32_001))).toBeCloseTo(1000.03, 2);
    expect(base64PcmDurationMs("")).toBe(0);
  });

  it("estimates paid-tier cost from input and output audio minutes", () => {
    expect(estimatePaidTierUsd(60_000)).toBeCloseTo(0.0368, 6);
    expect(estimatePaidTierUsd(0)).toBe(0);
  });

  it("formats durations as m:ss or h:mm:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65_400)).toBe("1:05");
    expect(formatDuration(3_725_000)).toBe("1:02:05");
  });
});
