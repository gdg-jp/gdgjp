import type { WifiConfig, WifiSecurity } from "./types";

export function escapeWifiQrField(value: string): string {
  if (!value) return "";
  let result = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "\\" || ch === "," || ch === ";" || ch === ":" || ch === '"') {
      result += "\\";
    }
    result += ch;
  }
  return result;
}

export function formatWifiQrPayload(config: WifiConfig): string {
  const ssid = config.ssid.trim();
  if (!ssid) return "";
  const security = config.security;
  const password = security === "nopass" ? "" : config.password;
  return `WIFI:S:${escapeWifiQrField(ssid)};T:${security};P:${escapeWifiQrField(password)};H:${config.hidden ? "true" : "false"};;`;
}

export function getSecurityLabel(security: WifiSecurity): string {
  switch (security) {
    case "WPA":
      return "WPA / WPA2";
    case "SAE":
      return "WPA3 (SAE)";
    case "WEP":
      return "WEP";
    case "nopass":
      return "パスワードなし";
  }
}
