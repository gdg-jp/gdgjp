import { expect, test } from "@playwright/test";

test("unauthenticated access to / redirects to /signin?return_to=%2F", async ({ request }) => {
  const response = await request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  expect(response.headers().location).toContain("/signin?return_to=%2F");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(response.headers()["permissions-policy"]).toContain("microphone=(self)");
});

test("unauthenticated access to /display redirects to /signin?return_to=%2Fdisplay", async ({
  request,
}) => {
  const response = await request.get("/display", { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  expect(response.headers().location).toContain("/signin?return_to=%2Fdisplay");
});

test("unauthenticated POST /api/auth/ephemeral-token returns 401 with security headers", async ({
  request,
}) => {
  const response = await request.post("/api/auth/ephemeral-token", {
    data: { targetLanguageCode: "ja", echoTargetLanguage: false },
  });
  expect(response.status()).toBe(401);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["x-frame-options"]).toBe("DENY");
});

test("organizer can access controller and member is blocked with 403 on token endpoint", async ({
  browser,
}) => {
  const organizerContext = await browser.newContext();
  const organizerPage = await organizerContext.newPage();
  await organizerPage.goto("/dev/login?as=organizer1&chapter=1:tokyo:organizer&return_to=/");
  await expect(organizerPage).toHaveURL(/\/$/);
  await expect(
    organizerPage.getByRole("heading", { name: "GDG Live Translate", level: 1 }),
  ).toBeVisible();
  await expect(organizerPage.getByRole("button", { name: "翻訳を開始" })).toBeEnabled();
  await organizerContext.close();

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  await memberPage.goto("/dev/login?as=member1&chapter=1:tokyo:member&return_to=/");
  await expect(memberPage.getByText("閲覧のみ可能（オーガナイザー権限が必要です）")).toBeVisible();
  await expect(memberPage.getByRole("button", { name: "翻訳を開始" })).toBeDisabled();

  const tokenStatus = await memberPage.evaluate(async () => {
    const res = await fetch("/api/auth/ephemeral-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetLanguageCode: "ja", echoTargetLanguage: false }),
    });
    return res.status;
  });
  expect(tokenStatus).toBe(403);
  await memberContext.close();
});

test("users without a chapter see /no-chapter and chapter users redirect to /", async ({
  browser,
}) => {
  const guestContext = await browser.newContext();
  const guestPage = await guestContext.newPage();
  await guestPage.goto("/dev/login?as=guest1&chapter=none&return_to=/no-chapter");
  await expect(guestPage).toHaveURL(/\/no-chapter$/);
  await expect(
    guestPage.getByRole("heading", { name: "GDG チャプターへの参加が必要です", level: 1 }),
  ).toBeVisible();
  await guestContext.close();

  const organizerContext = await browser.newContext();
  const organizerPage = await organizerContext.newPage();
  await organizerPage.goto(
    "/dev/login?as=organizer1&chapter=1:tokyo:organizer&return_to=/no-chapter",
  );
  await expect(organizerPage).toHaveURL(/\/$/);
  await organizerContext.close();
});
