import { describe, expect, it } from "vitest";
import { buildMaterialQrPlan, exportQrToSvg } from "./engine";
import { generateM3Theme } from "./m3-theme";
import { buildShapePathD, cookieNormalizedRadius } from "./shapes";
import type { ErrorCorrectionLevel } from "./types";

function readyPlan(content: string, ecLevel: ErrorCorrectionLevel, seed: number) {
  const result = buildMaterialQrPlan(content, ecLevel, seed);
  if (result.status !== "ready") throw new Error(`expected a plan, got ${result.status}`);
  return result.plan;
}

describe("material QR engine", () => {
  it("reports empty content and content beyond the QR capacity instead of throwing", () => {
    expect(buildMaterialQrPlan("", "M", 1)).toEqual({ status: "empty" });

    const long = `https://gdgs.jp/${"a".repeat(2000)}`;
    expect(buildMaterialQrPlan(long, "M", 1).status).toBe("ready");
    expect(buildMaterialQrPlan(long, "H", 1)).toEqual({ status: "tooLarge", ecLevel: "H" });
    expect(buildMaterialQrPlan("a".repeat(3000), "L", 1)).toEqual({
      status: "tooLarge",
      ecLevel: "L",
    });
  });

  it("covers every module cell exactly once across finder, data, and background shapes", () => {
    const plan = readyPlan("WIFI:S:GDG-Guest;T:WPA;P:welcome-2026;H:false;;", "M", 42);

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
    const plan = readyPlan("https://gdgs.jp/demo", "M", 123);
    const theme = generateM3Theme("#1B6EF3", false, "vibrant", false);

    const m3Svg = exportQrToSvg(plan, theme.qrColors, false, 800);
    expect(m3Svg).toContain("<svg ");
    expect(m3Svg).toContain('id="qr-modules"');
    expect(m3Svg).toContain('fill-rule="evenodd"');
    expect(m3Svg).toContain("<rect ");

    const classicSvg = exportQrToSvg(plan, theme.qrColors, true, 800);
    expect(classicSvg).toContain("<svg ");
    expect(classicSvg).toContain('fill="#000000"');
  });

  it("draws the standard SVG as seamless runs that reproduce the QR matrix exactly", () => {
    const plan = readyPlan("https://gdgs.jp/devfest26", "M", 7);
    const theme = generateM3Theme("#1B6EF3", false, "vibrant", false);
    const svg = exportQrToSvg(plan, theme.qrColors, true, 1000);
    expect(svg).not.toContain("<rect x=");

    const d = /<path fill="#000000" d="([^"]+)"/.exec(svg)?.[1] ?? "";
    const drawn = Array.from({ length: plan.size }, () => Array<boolean>(plan.size).fill(false));
    for (const [, x, y, width] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(width); i++) {
        drawn[Number(y) - 4][Number(x) - 4 + i] = true;
      }
    }
    expect(drawn).toEqual(plan.matrix);
  });
});
