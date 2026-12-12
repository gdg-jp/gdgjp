export type QrTab = "wifi" | "text";

export type WifiSecurity = "WPA" | "SAE" | "WEP" | "nopass";

export type ErrorCorrectionLevel = "L" | "M" | "Q" | "H";

export type ThemeMode = "system" | "light" | "dark";

export type ColorVariant = "tonalSpot" | "expressive" | "vibrant";

export interface WifiConfig {
  ssid: string;
  password: string;
  security: WifiSecurity;
  hidden: boolean;
}

export interface AppSettings {
  activeTab: QrTab;
  seedColor: string;
  themeMode: ThemeMode;
  colorVariant: ColorVariant;
  ecLevel: ErrorCorrectionLevel;
  highContrastQr: boolean;
  animateQr: boolean;
  showPasswordOnCard: boolean;
}

export const DEFAULT_SEED_COLORS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: "Pixel ブルー", hex: "#1B6EF3" },
  { name: "セージグリーン", hex: "#2E6C40" },
  { name: "オーシャンティール", hex: "#006A6A" },
  { name: "テラコッタ", hex: "#B3432A" },
  { name: "アンバーゴールド", hex: "#8F6200" },
  { name: "ローズクレイ", hex: "#984061" },
  { name: "フォレストモス", hex: "#4F6626" },
  { name: "スレートブルー", hex: "#3D5A80" },
];
