import {
  type DynamicScheme,
  Hct,
  MaterialDynamicColors,
  SchemeExpressive,
  SchemeTonalSpot,
  SchemeVibrant,
  argbFromHex,
  hexFromArgb,
} from "@material/material-color-utilities";
import type { ColorVariant } from "./types";

export interface QrColorPalette {
  backgroundSurface: string;
  primaryForeground: string;
  secondaryForeground: string;
  accentForeground: string;
  backgroundDot1: string;
  backgroundDot2: string;
  backgroundDot3: string;
}

export interface GeneratedM3Theme {
  cssVars: Record<string, string>;
  qrColors: QrColorPalette;
  metaThemeColor: string;
}

const mdc = new MaterialDynamicColors();

function createScheme(
  seedHex: string,
  isDark: boolean,
  variant: ColorVariant,
  contrastLevel = 0,
): DynamicScheme {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(seedHex) ? seedHex : "#1B6EF3";
  const hct = Hct.fromInt(argbFromHex(safeHex));
  switch (variant) {
    case "expressive":
      return new SchemeExpressive(hct, isDark, contrastLevel, "2025", "phone");
    case "vibrant":
      return new SchemeVibrant(hct, isDark, contrastLevel, "2025", "phone");
    case "tonalSpot":
      return new SchemeTonalSpot(hct, isDark, contrastLevel, "2025", "phone");
  }
}

function withAlpha(hex: string, alpha255: number): string {
  const argb = argbFromHex(hex);
  const r = (argb >> 16) & 0xff;
  const g = (argb >> 8) & 0xff;
  const b = argb & 0xff;
  const a = Math.max(0, Math.min(1, alpha255 / 255));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

export function generateM3Theme(
  seedHex: string,
  isDark: boolean,
  variant: ColorVariant,
  highContrastQr: boolean,
): GeneratedM3Theme {
  const uiScheme = createScheme(seedHex, isDark, variant, 0);
  const qrLightScheme = createScheme(seedHex, false, variant, highContrastQr ? 0.8 : 0);

  const color = (fn: () => { getArgb: (s: DynamicScheme) => number }, scheme = uiScheme) =>
    hexFromArgb(fn().getArgb(scheme));

  const surface = color(() => mdc.surface());

  const cssVars: Record<string, string> = {
    "--md-sys-color-surface": surface,
    "--md-sys-color-surface-container-lowest": color(() => mdc.surfaceContainerLowest()),
    "--md-sys-color-surface-container-low": color(() => mdc.surfaceContainerLow()),
    "--md-sys-color-surface-container": color(() => mdc.surfaceContainer()),
    "--md-sys-color-surface-container-high": color(() => mdc.surfaceContainerHigh()),
    "--md-sys-color-surface-container-highest": color(() => mdc.surfaceContainerHighest()),
    "--md-sys-color-on-surface": color(() => mdc.onSurface()),
    "--md-sys-color-on-surface-variant": color(() => mdc.onSurfaceVariant()),
    "--md-sys-color-primary": color(() => mdc.primary()),
    "--md-sys-color-on-primary": color(() => mdc.onPrimary()),
    "--md-sys-color-primary-container": color(() => mdc.primaryContainer()),
    "--md-sys-color-on-primary-container": color(() => mdc.onPrimaryContainer()),
    "--md-sys-color-secondary": color(() => mdc.secondary()),
    "--md-sys-color-on-secondary": color(() => mdc.onSecondary()),
    "--md-sys-color-secondary-container": color(() => mdc.secondaryContainer()),
    "--md-sys-color-on-secondary-container": color(() => mdc.onSecondaryContainer()),
    "--md-sys-color-tertiary": color(() => mdc.tertiary()),
    "--md-sys-color-on-tertiary": color(() => mdc.onTertiary()),
    "--md-sys-color-tertiary-container": color(() => mdc.tertiaryContainer()),
    "--md-sys-color-on-tertiary-container": color(() => mdc.onTertiaryContainer()),
    "--md-sys-color-outline": color(() => mdc.outline()),
    "--md-sys-color-outline-variant": color(() => mdc.outlineVariant()),
    "--md-sys-color-error": color(() => mdc.error()),
    "--md-sys-color-error-container": color(() => mdc.errorContainer()),
    "--md-sys-color-on-error-container": color(() => mdc.onErrorContainer()),
    "--md-sys-color-inverse-surface": color(() => mdc.inverseSurface()),
    "--md-sys-color-inverse-on-surface": color(() => mdc.inverseOnSurface()),
  };

  const qrPrimary = hexFromArgb(mdc.primary().getArgb(qrLightScheme));
  const qrSecondary = hexFromArgb(mdc.secondary().getArgb(qrLightScheme));
  const qrTertiary = hexFromArgb(mdc.tertiary().getArgb(qrLightScheme));
  const qrOnSurface = hexFromArgb(mdc.onSurface().getArgb(qrLightScheme));
  const qrSurfaceHighest = hexFromArgb(mdc.surfaceContainerHighest().getArgb(qrLightScheme));
  const qrTertiaryContainer = hexFromArgb(mdc.tertiaryContainer().getArgb(qrLightScheme));

  const qrColors: QrColorPalette = highContrastQr
    ? {
        backgroundSurface: "#FFFFFF",
        primaryForeground: "#0F131A",
        secondaryForeground: "#1D2430",
        accentForeground: "#0F131A",
        backgroundDot1: "rgba(15, 19, 26, 0.045)",
        backgroundDot2: "rgba(15, 19, 26, 0.03)",
        backgroundDot3: "rgba(15, 19, 26, 0.055)",
      }
    : {
        backgroundSurface: qrSurfaceHighest,
        primaryForeground: qrPrimary,
        secondaryForeground: qrSecondary,
        accentForeground: qrTertiary,
        backgroundDot1: withAlpha(qrPrimary, 38),
        backgroundDot2: withAlpha(qrOnSurface, 25),
        backgroundDot3: withAlpha(qrTertiaryContainer, 76),
      };

  return {
    cssVars,
    qrColors,
    metaThemeColor: surface,
  };
}
