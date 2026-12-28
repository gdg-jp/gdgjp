import { type Page, type TestInfo, expect, test } from "@playwright/test";
import { runAccountsD1, runLocalD1 } from "./support/local-d1";

const HOST = { id: 9101, slug: "e2e-meet-host", name: "GDG E2E Host" };
const KYOTO = { id: 9102, slug: "e2e-meet-kyoto", name: "GDG E2E Kyoto" };
const OSAKA = { id: 9103, slug: "e2e-meet-osaka", name: "GDG E2E Osaka" };
const CHAPTERS = [HOST, KYOTO, OSAKA];
const MEETING_ID = "e2e-directory-meeting";
const deleteChapters = `DELETE FROM chapters WHERE id IN (${CHAPTERS.map(({ id }) => id).join(", ")});`;

async function capture(
  page: Page,
  testInfo: TestInfo,
  name: string,
  { fullPage = true }: { fullPage?: boolean } = {},
) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY,
        )
        .map((animation) => animation.finished),
    ),
  );
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

function signInPath(returnTo: string) {
  const parameters = new URLSearchParams({
    as: "directoryorganizer",
    chapter: `${HOST.id}:${HOST.slug}:organizer`,
    return_to: returnTo,
  });
  return `/dev/login?${parameters}`;
}

test.beforeAll(() => {
  runAccountsD1(
    `${deleteChapters} INSERT INTO chapters (id, slug, name, kind, region) VALUES ${CHAPTERS.map(
      ({ id, slug, name }) => `(${id}, '${slug}', '${name}', 'gdg', 'kansai')`,
    ).join(", ")};`,
  );
});

test.afterAll(() => {
  runAccountsD1(deleteChapters);
});

test("/meetings/new は Accounts のチャプター一覧から招待先を選べる", async ({ page }, testInfo) => {
  await page.goto(signInPath("/meetings/new"));
  await expect(page).toHaveURL(/\/meetings\/new$/);

  await page.getByRole("button", { name: "他チャプターを追加" }).click();
  const chapter = page.getByRole("combobox", { name: "招待するチャプター" });
  await chapter.click();
  for (const { name } of CHAPTERS) {
    await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
  }
  await capture(page, testInfo, "new-chapter-options", { fullPage: false });

  await page.getByRole("option", { name: OSAKA.name, exact: true }).click();
  await expect(chapter).toHaveText(OSAKA.name);
  await expect(page.locator('input[name="additionalChapters"]')).toHaveValue(
    new RegExp(`${OSAKA.id}`),
  );
  await capture(page, testInfo, "new-chapter-selected");
});

test("会議の編集画面は保存済みの招待先を Accounts のチャプター名で表示し、変更できる", async ({
  page,
}, testInfo) => {
  await page.goto(signInPath("/"));
  await expect(page).toHaveURL(/\/$/);

  try {
    runLocalD1(`
      DELETE FROM meetings WHERE id = '${MEETING_ID}';
      INSERT INTO meetings (
        id, host_chapter_id, title, description, start_at, end_at, time_zone,
        access_type, status, created_by_user_id, created_by_email, created_at, updated_at
      ) VALUES (
        '${MEETING_ID}', ${HOST.id}, 'チャプター一覧の検証会議', '',
        '2099-12-01T10:00:00.000Z', '2099-12-01T11:00:00.000Z', 'Asia/Tokyo',
        'RESTRICTED', 'active', 'dev-user-directoryorganizer', 'directoryorganizer@dev.local',
        '2026-11-19T00:00:00.000Z', '2026-11-19T00:00:00.000Z'
      );
      INSERT INTO meeting_invitees (
        meeting_id, email_normalized, email, display_name, user_id, role, source_kinds
      ) VALUES (
        '${MEETING_ID}', 'directoryorganizer@dev.local', 'directoryorganizer@dev.local',
        'Directory Organizer', 'dev-user-directoryorganizer', 'cohost', '["creator"]'
      );
      INSERT INTO meeting_invite_sources (id, meeting_id, kind, chapter_id, role, created_at)
      VALUES (
        'e2e-directory-source', '${MEETING_ID}', 'chapter_all', ${KYOTO.id}, 'participant',
        '2026-11-19T00:00:00.000Z'
      );
    `);

    await page.goto(`/meetings/${MEETING_ID}/edit`);
    await expect(page.getByRole("heading", { name: "会議を編集", level: 1 })).toBeVisible();
    await expect(page.getByText(HOST.name)).toBeVisible();
    const chapter = page.getByRole("combobox", { name: "招待するチャプター" });
    await expect(chapter).toHaveText(KYOTO.name);
    await capture(page, testInfo, "edit-saved-chapter");

    await chapter.click();
    await page.getByRole("option", { name: OSAKA.name, exact: true }).click();
    await expect(chapter).toHaveText(OSAKA.name);
    await capture(page, testInfo, "edit-chapter-changed");
  } finally {
    runLocalD1(`DELETE FROM meetings WHERE id = '${MEETING_ID}';`);
  }
});
