import { type Page, type Response, type TestInfo, expect, test } from "@playwright/test";
import { organizerLogin, queryLocalD1, runAccountsD1, seedXAccount } from "./local-d1";

async function hydratedContributorSearch(page: Page) {
  const search = page.getByPlaceholder("名前またはメールアドレスで検索");
  let opened = false;
  const listen = (response: Response) => {
    if (
      response.url().includes("contributor-candidates") &&
      new URL(response.url()).searchParams.get("q") === ""
    )
      opened = true;
  };
  page.on("response", listen);
  await expect(async () => {
    await page.getByRole("heading", { name: "Settings" }).click();
    await search.click();
    await expect.poll(() => opened, { timeout: 2_000 }).toBe(true);
  }).toPass({ timeout: 25_000 });
  page.off("response", listen);
  return search;
}

for (const [chapterId, submit] of [
  [21, "click"],
  [22, "Enter"],
] as const) {
  test(`revoking an X account after the ID check submits on ${submit}`, async ({ page }) => {
    const account = {
      id: `xacc-e2e-revoke-${chapterId}`,
      chapterId,
      xUserId: `91000000000000${chapterId}`,
      username: `e2e_revoke_${chapterId}`,
    };
    seedXAccount(account);
    seedXAccount({
      id: `xacc-e2e-keep-${chapterId}`,
      chapterId,
      xUserId: `92000000000000${chapterId}`,
      username: `e2e_keep_${chapterId}`,
    });

    await page.goto(organizerLogin(`sns-e2e-revoke-${chapterId}`, chapterId, "/settings"));
    await hydratedContributorSearch(page);
    await page
      .getByText(`@${account.username}`, { exact: true })
      .locator("..")
      .getByRole("button", { name: "解除" })
      .click();
    const dialog = page.getByRole("alertdialog", { name: "Xアカウントの認可を解除しますか？" });
    await expect(dialog).toContainText(account.xUserId);
    const confirm = dialog.getByRole("button", { name: "削除する" });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole("textbox", { name: "X Account ID" }).fill(account.xUserId);
    await expect(confirm).toBeEnabled();

    const revoked = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url().includes("/settings/x"),
    );
    if (submit === "click") await confirm.click();
    else await dialog.getByRole("textbox", { name: "X Account ID" }).press("Enter");
    expect((await revoked).status()).toBeLessThan(400);

    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByText(`@${account.username}`)).toHaveCount(0);
    await expect(page.getByText(`@e2e_keep_${chapterId}`)).toBeVisible();
    expect(
      queryLocalD1<{ id: string; revoked: number }>(
        `SELECT id, revoked_at IS NOT NULL AS revoked FROM x_accounts WHERE chapter_id = ${chapterId} ORDER BY id`,
      ),
    ).toEqual([
      { id: `xacc-e2e-keep-${chapterId}`, revoked: 0 },
      { id: account.id, revoked: 1 },
    ]);
  });
}

test.describe("contributor search", () => {
  const chapterId = 23;
  const organizer = "sns-e2e-contributors";
  const candidate = { name: "E2E Candidate", email: "candidate@sns-e2e.invalid" };
  const existing = { name: "E2E Existing", email: "existing@sns-e2e.invalid" };
  const deleteFixtures = `
    DELETE FROM "user" WHERE id = 'dev-${organizer}' OR email LIKE '%@sns-e2e.invalid';
    DELETE FROM chapters WHERE id = ${chapterId};
  `;

  async function capture(page: Page, testInfo: TestInfo, name: string) {
    const path = testInfo.outputPath(`${name}.png`);
    await page.screenshot({ path });
    await testInfo.attach(name, { path, contentType: "image/png" });
  }

  test.beforeAll(() => {
    queryLocalD1(`
      DELETE FROM sns_contributors WHERE chapter_id = ${chapterId};
      INSERT INTO sns_contributors (chapter_id, user_email, granted_by_user_id, created_at)
      VALUES (${chapterId}, '${existing.email}', 'dev-user-e2e', '2026-01-01T00:00:00.000Z');
    `);
    runAccountsD1(`
      ${deleteFixtures}
      INSERT INTO chapters (id, slug, name, kind) VALUES
        (${chapterId}, 'sns-e2e-search', 'GDG SNS E2E', 'gdg');
      INSERT INTO "user" (id, name, email) VALUES
        ('dev-${organizer}', '${organizer}', '${organizer}@dev.local'),
        ('sns-e2e-candidate', '${candidate.name}', '${candidate.email}'),
        ('sns-e2e-existing', '${existing.name}', '${existing.email}');
      INSERT INTO memberships (user_id, chapter_id, role, status) VALUES
        ('dev-${organizer}', ${chapterId}, 'organizer', 'active');
    `);
  });

  test.afterAll(() => {
    runAccountsD1(deleteFixtures);
  });

  test("finds Accounts users by part of their address and adds the chosen one", async ({
    page,
  }, testInfo) => {
    await page.goto(organizerLogin(organizer, chapterId, "/settings"));
    const search = await hydratedContributorSearch(page);
    await search.fill("sns-e2e.inv");
    const suggestion = page.getByRole("button", { name: candidate.email });
    await expect(suggestion).toContainText(candidate.name);
    await expect(page.getByRole("button", { name: existing.email })).toHaveCount(0);
    await capture(page, testInfo, "contributor-candidates");

    await suggestion.click();
    await expect(search).toHaveValue(candidate.email);
    await page.getByRole("button", { name: "追加", exact: true }).click();
    await expect(page.getByRole("button", { name: "削除", exact: true })).toHaveCount(2);
    expect(
      queryLocalD1<{ user_email: string }>(
        `SELECT user_email FROM sns_contributors WHERE chapter_id = ${chapterId} ORDER BY user_email`,
      ).map((row) => row.user_email),
    ).toEqual([candidate.email, existing.email]);
  });

  test("explains a refusal by Accounts and keeps Settings", async ({ page }, testInfo) => {
    await page.goto(organizerLogin("sns-e2e-not-in-accounts", chapterId, "/settings"));
    await (await hydratedContributorSearch(page)).fill("member@example.com");

    await expect(
      page.getByText("Accounts でオーガナイザーまたは管理者と確認できず", { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await capture(page, testInfo, "contributor-search-refused");

    const direct = await page.request.get("/api/contributor-candidates?q=member");
    expect(direct.status()).toBe(403);
    expect(await direct.json()).toEqual({ candidates: [], error: "accounts_search_forbidden" });
  });
});

test("an invalid contributor email is reported on Settings", async ({ page }) => {
  await page.goto(organizerLogin("sns-e2e-contributor-email", 24, "/settings"));
  await (await hydratedContributorSearch(page)).fill("someone@localhost");
  await page.getByRole("button", { name: "追加", exact: true }).click();

  await expect(page.getByText("有効なメールアドレスを入力してください。")).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  expect(queryLocalD1("SELECT user_email FROM sns_contributors WHERE chapter_id = 24")).toEqual([]);
});

test("an album URL outside Google Photos is reported on Settings", async ({ page }) => {
  await page.goto(organizerLogin("sns-e2e-album", 25, "/settings"));
  await hydratedContributorSearch(page);
  await page
    .getByPlaceholder("https://photos.google.com/share/...")
    .fill("https://example.com/album");
  await page.getByRole("button", { name: "アルバムを保存" }).click();

  await expect(
    page.getByText("公開 Google Photos アルバムの HTTPS URL を入力してください。"),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  expect(queryLocalD1("SELECT id FROM google_photos_albums WHERE chapter_id = 25")).toEqual([]);

  await page
    .getByPlaceholder("https://photos.google.com/share/...")
    .fill("https://photos.google.com/share/e2e-album");
  await page.getByRole("button", { name: "アルバムを保存" }).click();
  await expect(page.getByRole("button", { name: "監視を停止" })).toBeVisible();
  await expect(
    page.getByText("公開 Google Photos アルバムの HTTPS URL を入力してください。"),
  ).toHaveCount(0);
});
