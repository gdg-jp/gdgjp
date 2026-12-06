import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const TINYURL_URL = `http://localhost:${process.env.CI ? 6174 : 5174}`;

test("the create dialog links to the QR app only once the short link is known", async ({
  page,
  context,
}) => {
  await context.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => route.fulfill({ status: 204 }),
  );
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const chapter = `${9000 + Math.floor(Math.random() * 900)}:qr-${suffix}:member`;
  const login = await page.goto(
    `${TINYURL_URL}/dev/login?as=qr${suffix}&chapter=${encodeURIComponent(chapter)}&return_to=/`,
  );
  expect(login?.status()).toBeLessThan(400);

  await page
    .getByRole("button", { name: /^Create link/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Create new link" });
  await expect(dialog).toBeVisible();

  const customizeButton = dialog.getByRole("button", { name: "Customize & Download" });
  const customizeLink = dialog.getByRole("link", { name: "Customize & Download" });
  await expect(customizeButton).toBeDisabled();
  await expect(customizeLink).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("create-dialog-qr-customize-disabled.png"),
  });

  await dialog.getByRole("button", { name: "Generate random slug" }).click();
  const slug = await dialog.locator("#create-slug").inputValue();
  expect(slug).toMatch(/^[a-zA-Z0-9_-]+$/);

  await expect(customizeLink).toBeVisible();
  const href = new URL((await customizeLink.getAttribute("href")) ?? "");
  expect(href.searchParams.get("text")).toMatch(new RegExp(`^https://[^/]+/${slug}$`));
  await page.screenshot({ path: test.info().outputPath("create-dialog-qr-customize.png") });

  await dialog.locator("#create-slug").fill("");
  await expect(customizeButton).toBeDisabled();
});
