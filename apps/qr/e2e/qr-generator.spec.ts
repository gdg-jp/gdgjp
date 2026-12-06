import { expect, test } from "@playwright/test";

test("generates Wi-Fi QR, toggles classic mode, and persists appearance settings", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Material QR");
  await expect(page.locator("#qr-canvas-button canvas")).toBeVisible();

  await page.fill("#wifi-ssid-input", "DevFest-Tokyo");
  await page.fill("#wifi-password-input", "tokyo-2026");
  await expect(page.getByRole("heading", { level: 2, name: "DevFest-Tokyo" })).toBeVisible();

  await page.click("#qr-canvas-button");
  await expect(page.locator("#toggle-qr-style-btn")).toHaveAttribute("aria-pressed", "true");
  await page.click("#toggle-qr-style-btn");
  await expect(page.locator("#toggle-qr-style-btn")).toHaveAttribute("aria-pressed", "false");

  await page.click("#theme-dark");
  await page.click("#ec-H");
  await page.reload({ waitUntil: "domcontentloaded" });

  await expect(page.locator("#theme-dark")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#ec-H")).toHaveAttribute("aria-pressed", "true");
});

test("opens URL tab prefilled when launched via TinyURL query parameters", async ({ page }) => {
  await page.goto("/?text=https%3A%2F%2Fgdgs.jp%2Fdevfest&title=DevFest%20Japan", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#tab-text")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#qr-text-input")).toHaveValue("https://gdgs.jp/devfest");
  await expect(page.getByRole("heading", { level: 2, name: "DevFest Japan" })).toBeVisible();
});
