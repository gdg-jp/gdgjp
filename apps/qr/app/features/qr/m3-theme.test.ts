import { describe, expect, it } from "vitest";
import { generateM3Theme } from "./m3-theme";

describe("generateM3Theme", () => {
  it("generates Material 3 dynamic tokens and light-mode QR colors even in dark UI", () => {
    const light = generateM3Theme("#1B6EF3", false, "expressive", false);
    const dark = generateM3Theme("#1B6EF3", true, "expressive", false);

    expect(light.cssVars["--md-sys-color-primary"]).toMatch(/^#[0-9a-f]{6}$/i);
    expect(dark.cssVars["--md-sys-color-surface"]).not.toBe(
      light.cssVars["--md-sys-color-surface"],
    );
    expect(dark.qrColors.backgroundSurface).toBe(light.qrColors.backgroundSurface);
    expect(dark.qrColors.primaryForeground).toBe(light.qrColors.primaryForeground);
  });

  it("forces pure white background and near-black modules in high-contrast QR mode", () => {
    const hc = generateM3Theme("#B3432A", true, "tonalSpot", true);
    expect(hc.qrColors.backgroundSurface).toBe("#FFFFFF");
    expect(hc.qrColors.primaryForeground).toBe("#0F131A");
  });
});
