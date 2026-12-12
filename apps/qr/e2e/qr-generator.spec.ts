import { readFile } from "node:fs/promises";
import { type Page, expect, test } from "@playwright/test";
import { readBarcodes } from "zxing-wasm/reader";

const SHORT_URL = "https://gdgs.jp/devfest26";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function decodePng(png: Uint8Array): Promise<string | null> {
  const [result] = await readBarcodes(png, { formats: ["QRCode"], tryHarder: false });
  return result?.isValid ? result.text : null;
}

async function rasterizeOnWhite(page: Page, dataUrl: string): Promise<Uint8Array> {
  const png = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const scale = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }, dataUrl);
  return Buffer.from(png.slice(png.indexOf(",") + 1), "base64");
}

async function decodeDataUrl(page: Page, dataUrl: string): Promise<string | null> {
  return decodePng(await rasterizeOnWhite(page, dataUrl));
}

async function decodeCanvas(page: Page): Promise<string | null> {
  const canvas = page.locator("#qr-canvas-button canvas");
  await expect(canvas).toBeVisible();
  return decodePng(await canvas.screenshot());
}

async function decodeDownload(page: Page, button: string, type: string): Promise<string | null> {
  const [download] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  const bytes = await readFile(await download.path());
  return decodeDataUrl(page, `data:${type};base64,${bytes.toString("base64")}`);
}

async function capture(page: Page, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
}

async function expectEveryRenderingToDecode(page: Page, payload: string) {
  await expect.poll(() => decodeCanvas(page)).toBe(payload);
  expect(await decodeDownload(page, "#download-png-btn", "image/png")).toBe(payload);
  expect(await decodeDownload(page, "#download-svg-btn", "image/svg+xml")).toBe(payload);
}

test("opens on the URL tab and encodes the URL in standard and Material 3 styles", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Material QR");
  await expect(page.getByRole("tab")).toHaveText(["URL / テキスト", "Wi-Fi 共有"]);
  await expect(page.locator("#tab-text")).toHaveAttribute("aria-selected", "true");

  await page.fill("#qr-text-input", SHORT_URL);
  const styleToggle = page.locator("#toggle-qr-style-btn");
  await expect(styleToggle).toHaveAttribute("aria-pressed", "false");
  await expectEveryRenderingToDecode(page, SHORT_URL);
  await capture(page, "url-standard");

  await page.click("#qr-canvas-button");
  await expect(styleToggle).toHaveAttribute("aria-pressed", "true");
  await expectEveryRenderingToDecode(page, SHORT_URL);
  await capture(page, "url-material");

  await styleToggle.click();
  await expect(styleToggle).toHaveAttribute("aria-pressed", "false");
});

test("encodes Wi-Fi credentials, keeping SSID spaces, and persists appearance settings", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.click("#tab-wifi");
  await page.fill("#wifi-ssid-input", " DevFest Tokyo ");
  await page.fill("#wifi-password-input", "tokyo;2026");
  const payload = "WIFI:S: DevFest Tokyo ;T:WPA;P:tokyo\\;2026;H:false;;";

  await expectEveryRenderingToDecode(page, payload);
  await capture(page, "wifi-standard");
  await page.click("#toggle-qr-style-btn");
  await expectEveryRenderingToDecode(page, payload);
  await capture(page, "wifi-material");

  await page.click("#theme-dark");
  await page.click("#ec-H");
  await expect.poll(() => decodeCanvas(page)).toBe(payload);
  await page.reload({ waitUntil: "networkidle" });

  await expect(page.locator("#tab-wifi")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#theme-dark")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#ec-H")).toHaveAttribute("aria-pressed", "true");
});

test("keeps over-capacity input and recovers when the content fits again", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const longText = `https://gdgs.jp/${"a".repeat(2000)}`;
  await page.fill("#qr-text-input", longText);
  await expect(page.locator("#qr-canvas-button canvas")).toBeVisible();

  await page.click("#ec-H");
  await expect(page.locator("#qr-too-large")).toBeVisible();
  await expect(page.locator("#qr-text-input")).toHaveValue(longText);
  for (const button of ["#download-png-btn", "#download-svg-btn", "#print-card-btn"]) {
    await expect(page.locator(button)).toBeDisabled();
  }
  await capture(page, "too-large");

  await page.click("#ec-M");
  await expect(page.locator("#qr-too-large")).toHaveCount(0);
  await expect(page.locator("#qr-canvas-button canvas")).toBeVisible();
  await expect(page.locator("#download-png-btn")).toBeEnabled();
});

test("opens the URL tab prefilled from TinyURL query parameters without truncation", async ({
  page,
}) => {
  await page.goto("/?text=https%3A%2F%2Fgdgs.jp%2Fdevfest&title=DevFest%20Japan", {
    waitUntil: "networkidle",
  });
  await expect(page.locator("#tab-text")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#qr-text-input")).toHaveValue("https://gdgs.jp/devfest");
  await expect(page.getByRole("heading", { level: 2, name: "DevFest Japan" })).toBeVisible();
  await expect.poll(() => decodeCanvas(page)).toBe("https://gdgs.jp/devfest");
  await capture(page, "tinyurl-deep-link");

  const longUrl = `https://gdgs.jp/r?id=${"1234567890".repeat(200)}&sig=end`;
  await page.goto(`/?text=${encodeURIComponent(longUrl)}`, { waitUntil: "networkidle" });
  await expect(page.locator("#qr-text-input")).toHaveValue(longUrl);
  await expect(page.locator("#qr-canvas-button canvas")).toBeVisible();
});

test("browser printing shows the card for the latest input", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.click("#tab-wifi");
  const printImage = page.locator(".m3-print-qr-img");

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".m3-print-card")).toBeVisible();
  await expect(page.locator(".m3-screen-only")).toBeHidden();
  expect(await decodeDataUrl(page, (await printImage.getAttribute("src")) ?? "")).toBe(
    "WIFI:S:GDG-Japan-Guest;T:WPA;P:welcome-to-gdg;H:false;;",
  );

  await page.emulateMedia({ media: "screen" });
  await page.fill("#wifi-ssid-input", "Hall-B");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".m3-print-meta")).toContainText("Hall-B");
  expect(await decodeDataUrl(page, (await printImage.getAttribute("src")) ?? "")).toBe(
    "WIFI:S:Hall-B;T:WPA;P:welcome-to-gdg;H:false;;",
  );
  await capture(page, "print-card");
});
