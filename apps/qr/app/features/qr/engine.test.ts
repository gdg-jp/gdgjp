import { describe, expect, it } from "vitest";
import { buildMaterialQrPlan, exportQrToSvg } from "./engine";
import { generateM3Theme } from "./m3-theme";
import { buildShapePathD, cookieNormalizedRadius } from "./shapes";

describe("material QR engine", () => {
  it("covers every module cell exactly once across finder, data, and background shapes", () => {
    const plan = buildMaterialQrPlan("WIFI:S:GDG-Guest;T:WPA;P:welcome-2026;H:false;;", "M", 42);
    expect(plan).not.toBeNull();
    if (!plan) return;

    const covered = Array.from({ length: plan.size }, () => Array<number>(plan.size).fill(0));
    const allShapes = [...plan.finderShapes, ...plan.dataShapes, ...plan.backgroundShapes];

    for (const shape of allShapes) {
      if (shape.kind === "finder_ring") {
        for (let dy = 0; dy < 7; dy++) {
          for (let dx = 0; dx < 7; dx++) {
            const isCenter = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
            if (!isCenter) covered[shape.row + dy][shape.col + dx] += 1;
          }
        }
      } else {
        for (let dy = 0; dy < shape.h; dy++) {
          for (let dx = 0; dx < shape.w; dx++) {
            covered[shape.row + dy][shape.col + dx] += 1;
          }
        }
      }
    }

    for (let row = 0; row < plan.size; row++) {
      for (let col = 0; col < plan.size; col++) {
        expect(covered[row][col]).toBe(1);
      }
    }
    expect(plan.finderShapes).toHaveLength(6);
    const centerKinds = plan.finderShapes
      .filter((s) => s.kind !== "finder_ring")
      .map((s) => s.kind);
    expect(new Set(centerKinds)).toEqual(
      new Set(["square_wiggle_star", "square_hexagonal", "square_circle"]),
    );
    expect(plan.ambientDots.length).toBeGreaterThan(0);
  });

  it("uses circular finder rings and a 4-sided indented cookie background", () => {
    const ringPath = buildShapePathD("finder_ring", 70, 70);
    expect(ringPath).toContain("A 35 35");
    expect(ringPath).toContain("A 25 25");

    const waistRadius = cookieNormalizedRadius(0);
    const cornerRadius = cookieNormalizedRadius(Math.PI / 4);
    expect(cornerRadius).toBeGreaterThan(waistRadius + 0.25);
    expect(cookieNormalizedRadius(Math.PI / 2)).toBeCloseTo(waistRadius, 4);
  });

  it("exports valid SVG markup in both Material 3 and standard modes", () => {
    const plan = buildMaterialQrPlan("https://gdgs.jp/demo", "M", 123);
    const theme = generateM3Theme("#1B6EF3", false, "vibrant", false);
    expect(plan).not.toBeNull();
    if (!plan) return;

    const m3Svg = exportQrToSvg(plan, theme.qrColors, false, 800);
    expect(m3Svg).toContain("<svg ");
    expect(m3Svg).toContain('id="qr-modules"');
    expect(m3Svg).toContain('fill-rule="evenodd"');
    expect(m3Svg).toContain("<rect ");

    const classicSvg = exportQrToSvg(plan, theme.qrColors, true, 800);
    expect(classicSvg).toContain("<svg ");
    expect(classicSvg).toContain('fill="#000000"');
  });
});
