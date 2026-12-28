import { type Page, type TestInfo, expect, test } from "@playwright/test";
import { runAccountsD1, runLocalD1 } from "./support/local-d1";

const HOST = { id: 9101, slug: "e2e-meet-host", name: "GDG E2E Host" };
const KYOTO = { id: 9102, slug: "e2e-meet-kyoto", name: "GDG E2E Kyoto" };
const OSAKA = { id: 9103, slug: "e2e-meet-osaka", name: "GDG E2E Osaka" };
const CHAPTERS = [HOST, KYOTO, OSAKA];
const MEETING_ID = "e2e-directory-meeting";
const AVATAR_URL = "https://avatars.e2e.invalid/kyoto-member.png";
const AVATAR_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const ACCOUNTS_USERS = [
  { sub: "dev-directoryorganizer", email: "directoryorganizer@dev.local", image: null },
  { sub: "e2e-host-organizer", email: "host-organizer@e2e.invalid", image: null },
  { sub: "e2e-kyoto-organizer", email: "kyoto-organizer@e2e.invalid", image: null },
  { sub: "e2e-kyoto-member", email: "kyoto-member@e2e.invalid", image: AVATAR_URL },
  { sub: "e2e-kyoto-pending", email: "kyoto-pending@e2e.invalid", image: null },
];
const MEMBERSHIPS = [
  { sub: "dev-directoryorganizer", chapter: HOST, role: "organizer", status: "active" },
  { sub: "e2e-host-organizer", chapter: HOST, role: "organizer", status: "active" },
  { sub: "e2e-kyoto-organizer", chapter: KYOTO, role: "organizer", status: "active" },
  { sub: "e2e-kyoto-member", chapter: KYOTO, role: "member", status: "active" },
  { sub: "e2e-kyoto-pending", chapter: KYOTO, role: "member", status: "pending" },
];
const deleteAccountsFixtures = `
  DELETE FROM memberships WHERE chapter_id IN (${CHAPTERS.map(({ id }) => id).join(", ")});
  DELETE FROM chapters WHERE id IN (${CHAPTERS.map(({ id }) => id).join(", ")});
  DELETE FROM "user" WHERE id IN (${ACCOUNTS_USERS.map(({ sub }) => `'${sub}'`).join(", ")});
`;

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

function seedMeeting(relatedRows: string) {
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
    ${relatedRows}
  `);
}

test.beforeAll(() => {
  runAccountsD1(
    `${deleteAccountsFixtures}
    INSERT INTO chapters (id, slug, name, kind, region) VALUES ${CHAPTERS.map(
      ({ id, slug, name }) => `(${id}, '${slug}', '${name}', 'gdg', 'kansai')`,
    ).join(", ")};
    INSERT INTO "user" (id, name, email, image) VALUES ${ACCOUNTS_USERS.map(
      ({ sub, email, image }) =>
        `('${sub}', '${sub}', '${email}', ${image ? `'${image}'` : "NULL"})`,
    ).join(", ")};
    INSERT INTO memberships (user_id, chapter_id, role, status) VALUES ${MEMBERSHIPS.map(
      ({ sub, chapter, role, status }) => `('${sub}', ${chapter.id}, '${role}', '${status}')`,
    ).join(", ")};`,
  );
});

test.afterAll(() => {
  runAccountsD1(deleteAccountsFixtures);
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
    seedMeeting(`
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

test("人数の事前確認は Accounts の在籍メンバーだけを数える", async ({ page }, testInfo) => {
  await page.goto(signInPath("/meetings/new"));
  await page.getByRole("button", { name: "他チャプターを追加" }).click();
  await page.getByRole("combobox", { name: "招待するチャプター" }).click();
  await page.getByRole("option", { name: KYOTO.name, exact: true }).click();
  await page.getByRole("combobox", { name: "招待対象の範囲" }).click();
  await page.getByRole("option", { name: "Organizer + Member", exact: true }).click();
  await page.getByRole("button", { name: "人数を確認" }).click();

  const count = (term: string) =>
    page.getByRole("term").filter({ hasText: term }).locator("xpath=following-sibling::dd");
  await expect(count("他チャプター")).toHaveText("2 名");
  await expect(count("重複統合後 合計")).toContainText("4 名");
  await expect(page.getByText("招待者数の確認エラー")).toHaveCount(0);
  await capture(page, testInfo, "new-invitee-counts");
});

test("Accounts に所属がないユーザーの事前確認は、所属が必要だと表示する", async ({
  page,
}, testInfo) => {
  await page.goto(
    `/dev/login?${new URLSearchParams({
      as: "directorystranger",
      chapter: `${HOST.id}:${HOST.slug}:organizer`,
      return_to: "/meetings/new",
    })}`,
  );
  await page.getByRole("button", { name: "人数を確認" }).click();

  await expect(page.getByText("いずれかのチャプターへの所属が必要です")).toBeVisible();
  await capture(page, testInfo, "new-invitee-counts-refused");
});

test("会議の詳細は招待者のアイコンを Accounts から取得する", async ({ page }, testInfo) => {
  await page.route(AVATAR_URL, (route) =>
    route.fulfill({ contentType: "image/png", body: AVATAR_PNG }),
  );
  await page.goto(signInPath("/"));
  await expect(page).toHaveURL(/\/$/);

  try {
    seedMeeting(`
      INSERT INTO meeting_invitees (
        meeting_id, email_normalized, email, display_name, user_id, role, source_kinds
      ) VALUES (
        '${MEETING_ID}', 'kyoto-member@e2e.invalid', 'kyoto-member@e2e.invalid',
        'Kyoto Member', 'e2e-kyoto-member', 'participant', '["chapter_all"]'
      );
    `);

    await page.goto(`/meetings/${MEETING_ID}`);
    await expect(page.getByRole("img", { name: "Kyoto Member" })).toHaveAttribute(
      "src",
      AVATAR_URL,
    );
    await capture(page, testInfo, "detail-invitee-avatar");
  } finally {
    runLocalD1(`DELETE FROM meetings WHERE id = '${MEETING_ID}';`);
  }
});
