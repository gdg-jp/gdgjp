import { describe, expect, it } from "vitest";
import { escapeWifiQrField, formatWifiQrPayload, getSecurityLabel } from "./wifi-formatter";

describe("wifi-formatter", () => {
  it("escapes special QR delimiter characters matching AOSP WifiNetworkConfig", () => {
    expect(escapeWifiQrField('a\\b;c,d:e"f')).toBe('a\\\\b\\;c\\,d\\:e\\"f');
    expect(escapeWifiQrField("normal-ssid_123")).toBe("normal-ssid_123");
    expect(escapeWifiQrField("")).toBe("");
  });

  it("formats WPA, SAE, and open Wi-Fi payloads", () => {
    expect(
      formatWifiQrPayload({
        ssid: "GDG:Guest;2026",
        password: "p@ss,word\\1",
        security: "WPA",
        hidden: false,
      }),
    ).toBe("WIFI:S:GDG\\:Guest\\;2026;T:WPA;P:p@ss\\,word\\\\1;H:false;;");

    expect(
      formatWifiQrPayload({
        ssid: "Office-WPA3",
        password: "secret",
        security: "SAE",
        hidden: true,
      }),
    ).toBe("WIFI:S:Office-WPA3;T:SAE;P:secret;H:true;;");

    expect(
      formatWifiQrPayload({
        ssid: "OpenCafe",
        password: "ignored",
        security: "nopass",
        hidden: false,
      }),
    ).toBe("WIFI:S:OpenCafe;T:nopass;P:;H:false;;");
  });

  it("keeps leading and trailing spaces that belong to the SSID", () => {
    expect(
      formatWifiQrPayload({
        ssid: " Guest ",
        password: "secret",
        security: "WPA",
        hidden: false,
      }),
    ).toBe("WIFI:S: Guest ;T:WPA;P:secret;H:false;;");
  });

  it("returns empty payload when SSID is blank", () => {
    expect(
      formatWifiQrPayload({
        ssid: "   ",
        password: "secret",
        security: "WPA",
        hidden: false,
      }),
    ).toBe("");
  });

  it("returns Japanese labels for security types", () => {
    expect(getSecurityLabel("WPA")).toBe("WPA / WPA2");
    expect(getSecurityLabel("SAE")).toBe("WPA3 (SAE)");
    expect(getSecurityLabel("WEP")).toBe("WEP");
    expect(getSecurityLabel("nopass")).toBe("パスワードなし");
  });
});
