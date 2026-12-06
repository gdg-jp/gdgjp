import { type Page, expect, test } from "@playwright/test";

async function waitForQrCanvasRendered(page: Page) {
  const canvas = page.locator("#qr-canvas-button canvas");
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((element) => {
        if (!(element instanceof HTMLCanvasElement)) return false;
        const ctx = element.getContext("2d");
        if (!ctx || element.width === 0 || element.height === 0) return false;
        const x = Math.floor(element.width / 2);
        const y = Math.floor(element.height / 2);
        return (ctx.getImageData(x, y, 1, 1).data[3] ?? 0) > 0;
      }),
    )
    .toBe(true);
}

test("generates Wi-Fi QR, toggles classic mode, and persists appearance settings", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Material QR");
  await waitForQrCanvasRendered(page);

  await page.fill("#wifi-ssid-input", "DevFest-Tokyo");
  await page.fill("#wifi-password-input", "tokyo-2026");
  await expect(page.getByRole("heading", { level: 2, name: "DevFest-Tokyo" })).toBeVisible();

  await page.click("#qr-canvas-button");
  await expect(page.locator("#toggle-qr-style-btn")).toHaveAttribute("aria-pressed", "true");
  await page.click("#toggle-qr-style-btn");
  await expect(page.locator("#toggle-qr-style-btn")).toHaveAttribute("aria-pressed", "false");

  await page.click("#theme-dark");
  await page.click("#ec-H");
  await expect(page.locator("#theme-dark")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#ec-H")).toHaveAttribute("aria-pressed", "true");
  await page.reload({ waitUntil: "networkidle" });

  await expect(page.locator("#theme-dark")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#ec-H")).toHaveAttribute("aria-pressed", "true");
});

test("opens URL tab prefilled when launched via TinyURL query parameters", async ({ page }) => {
  await page.goto("/?text=https%3A%2F%2Fgdgs.jp%2Fdevfest&title=DevFest%20Japan", {
    waitUntil: "networkidle",
  });
  await expect(page.locator("#tab-text")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#qr-text-input")).toHaveValue("https://gdgs.jp/devfest");
  await expect(page.getByRole("heading", { level: 2, name: "DevFest Japan" })).toBeVisible();
  await waitForQrCanvasRendered(page);
});
