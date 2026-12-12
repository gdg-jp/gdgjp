import { describe, expect, it } from "vitest";
import { buildQrAppUrl } from "./qr-url";

describe("buildQrAppUrl", () => {
  it("builds a qr.gdgs.jp link with encoded target URL and optional title", () => {
    expect(buildQrAppUrl("https://gdgs.jp/devfest", "https://qr.gdgs.jp", "DevFest 2026")).toBe(
      "https://qr.gdgs.jp/?text=https%3A%2F%2Fgdgs.jp%2Fdevfest&title=DevFest+2026",
    );
  });

  it("omits empty title and falls back to default origin", () => {
    expect(buildQrAppUrl("https://gdgs.jp/abc", "", "   ")).toBe(
      "https://qr.gdgs.jp/?text=https%3A%2F%2Fgdgs.jp%2Fabc",
    );
  });
});
