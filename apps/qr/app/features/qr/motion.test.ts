import { describe, expect, it } from "vitest";
import {
  DampedSpring,
  calculateBackgroundAlpha,
  calculateBackgroundScale,
  cosineZoomIn,
  emphasizedInterpolate,
} from "./motion";

describe("motion curves", () => {
  it("produces spring overshoot and settles at 1", () => {
    const spring = new DampedSpring(60, 0.63);
    expect(spring.positionAtMs(0)).toBe(0);
    expect(spring.positionAtMs(600)).toBeGreaterThan(1);
    expect(spring.positionAtMs(1600)).toBe(1);
  });

  it("evaluates emphasized interpolator monotonically from 0 to 1", () => {
    expect(emphasizedInterpolate(0)).toBe(0);
    expect(emphasizedInterpolate(1)).toBe(1);
    const early = emphasizedInterpolate(0.15);
    const mid = emphasizedInterpolate(0.4);
    const late = emphasizedInterpolate(0.8);
    expect(early).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(early);
    expect(late).toBeGreaterThan(mid);
    expect(late).toBeLessThan(1);
  });

  it("evaluates cosine zoom-in and background entrance curves", () => {
    expect(cosineZoomIn(0)).toBe(0);
    expect(cosineZoomIn(0.5)).toBeCloseTo(0.5, 4);
    expect(cosineZoomIn(1)).toBe(1);
    expect(calculateBackgroundScale(100)).toBe(0);
    expect(calculateBackgroundScale(1200)).toBe(1);
    expect(calculateBackgroundAlpha(100)).toBe(0);
    expect(calculateBackgroundAlpha(700)).toBe(1);
  });
});
