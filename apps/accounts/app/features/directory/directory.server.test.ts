import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { ChapterRole } from "@gdgjp/gdg-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_DIRECTORY_CHAPTER_IDS,
  MAX_DIRECTORY_EMAILS,
  MAX_DIRECTORY_QUERY_LENGTH,
  findDirectoryUsersByEmail,
  listDirectoryMembers,
  searchDirectoryUsers,
} from "./directory.server";

const ALICE_IMAGE = "https://lh3.googleusercontent.com/a/alice=s96-c";

function directory() {
  const raw = new DatabaseSync(":memory:");
  const migrations = new URL("../../../migrations/", import.meta.url);
  for (const file of readdirSync(migrations).sort()) {
    if (file.endsWith(".sql")) raw.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  raw.exec(`
    DELETE FROM chapters;
    INSERT INTO chapters (id, slug, name, kind) VALUES
      (1, 'gdg-tokyo', 'GDG Tokyo', 'gdg'),
      (2, 'gdg-osaka', 'GDG Osaka', 'gdg');
    INSERT INTO "user" (id, name, email, image, is_admin) VALUES
      ('organizer', 'Alice', 'alice@example.com', '${ALICE_IMAGE}', 0),
      ('member', 'Bob 100%', 'b.ob@gmail.com', 'http://insecure.example.com/bob.png', 0),
      ('pending', 'Carol', 'carol@example.com', NULL, 0),
      ('outsider', 'Dave', 'dave@example.com', NULL, 0),
      ('admin', 'Eve', 'eve@example.com', NULL, 1);
    INSERT INTO memberships (user_id, chapter_id, role, status) VALUES
      ('organizer', 1, 'organizer', 'active'),
      ('member', 1, 'member', 'active'),
      ('organizer', 2, 'member', 'active'),
      ('pending', 1, 'organizer', 'pending');
  `);
  const boundValues: number[] = [];
  const statement = (sql: string, params: SQLInputValue[] = []) => ({
    bind: (...next: SQLInputValue[]) => {
      boundValues.push(next.length);
      return statement(sql, next);
    },
    first: async () => raw.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: raw.prepare(sql).all(...params) }),
  });
  const db = { prepare: (sql: string) => statement(sql) } as unknown as D1Database;
  const insertUser = raw.prepare(`INSERT INTO "user" (id, name, email, image) VALUES (?, ?, ?, ?)`);
  const addUsers = (users: { email: string; image: string | null }[]) => {
    for (const { email, image } of users) insertUser.run(email, email, email, image);
  };
  return { db, boundValues, addUsers };
}

const brokenDb = {
  prepare() {
    throw new Error("D1 connection lost");
  },
} as unknown as D1Database;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("listDirectoryMembers", () => {
  it("lists active members of the requested chapters, organizers first", async () => {
    const { db } = directory();
    const tokyo = { chapterId: 1, chapterSlug: "gdg-tokyo", chapterName: "GDG Tokyo" };
    const alice = { userId: "organizer", name: "Alice", email: "alice@example.com" };
    await expect(
      listDirectoryMembers(db, { actorSub: "member", chapterIds: [2, 1, 1] }),
    ).resolves.toEqual({
      ok: true,
      members: [
        { ...alice, ...tokyo, role: "organizer" },
        {
          userId: "member",
          name: "Bob 100%",
          email: "b.ob@gmail.com",
          ...tokyo,
          role: "member",
        },
        {
          ...alice,
          chapterId: 2,
          chapterSlug: "gdg-osaka",
          chapterName: "GDG Osaka",
          role: "member",
        },
      ],
    });
  });

  it("filters by role", async () => {
    const { db } = directory();
    const result = await listDirectoryMembers(db, {
      actorSub: "member",
      chapterIds: [1, 2],
      roles: ["organizer"],
    });
    expect(result.ok && result.members.map((member) => member.userId)).toEqual(["organizer"]);
  });

  it("refuses an actor without an active membership", async () => {
    const { db } = directory();
    for (const actorSub of ["pending", "outsider", "admin", "missing", " "]) {
      await expect(
        listDirectoryMembers(db, { actorSub, chapterIds: [1] }),
        actorSub,
      ).resolves.toEqual({ ok: false, code: "forbidden" });
    }
  });

  it("names the invalid input", async () => {
    const { db } = directory();
    const call = (chapterIds: unknown, roles?: unknown) =>
      listDirectoryMembers(db, {
        actorSub: "member",
        chapterIds: chapterIds as number[],
        roles: roles as ChapterRole[],
      });
    for (const chapterIds of [undefined, [0], [1.5], ["1"]]) {
      await expect(call(chapterIds)).resolves.toEqual({ ok: false, code: "invalid_chapter_ids" });
    }
    const tooMany = Array.from({ length: MAX_DIRECTORY_CHAPTER_IDS + 1 }, (_, index) => index + 1);
    await expect(call(tooMany)).resolves.toEqual({ ok: false, code: "too_many_chapters" });
    for (const roles of [[], ["admin"], "organizer"]) {
      await expect(call([1], roles)).resolves.toEqual({ ok: false, code: "invalid_roles" });
    }
    await expect(call([])).resolves.toEqual({ ok: true, members: [] });
  });
});

describe("findDirectoryUsersByEmail", () => {
  it("returns registered addresses with a safe avatar and nothing else about the user", async () => {
    const { db } = directory();
    const result = await findDirectoryUsersByEmail(db, {
      actorSub: "outsider",
      emails: ["ALICE@example.com", "bob@gmail.com", "carol@example.com", "nobody@example.com"],
    });
    expect(result.ok && result.users).toHaveLength(3);
    expect(result.ok && result.users).toEqual(
      expect.arrayContaining([
        { emailNormalized: "alice@example.com", image: ALICE_IMAGE },
        { emailNormalized: "bob@gmail.com", image: null },
        { emailNormalized: "carol@example.com", image: null },
      ]),
    );
  });

  it("ignores dots in Gmail and Googlemail addresses only", async () => {
    const { db, addUsers } = directory();
    addUsers([
      { email: "g.mail@googlemail.com", image: null },
      { email: "first.last@example.com", image: null },
    ]);
    const result = await findDirectoryUsersByEmail(db, {
      actorSub: "member",
      emails: ["BOB@gmail.com", "gmail@googlemail.com", "firstlast@example.com"],
    });
    expect(result.ok && result.users.map((user) => user.emailNormalized).sort()).toEqual([
      "bob@gmail.com",
      "gmail@googlemail.com",
    ]);
  });

  it.each([
    "   ",
    "http://example.com/a.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "https://user:pass@example.com/a.png",
  ])("withholds the avatar URL %j", async (image) => {
    const { db, addUsers } = directory();
    addUsers([{ email: "avatar@example.com", image }]);
    await expect(
      findDirectoryUsersByEmail(db, { actorSub: "member", emails: ["avatar@example.com"] }),
    ).resolves.toEqual({
      ok: true,
      users: [{ emailNormalized: "avatar@example.com", image: null }],
    });
  });

  it("refuses an unknown actor and names invalid input", async () => {
    const { db } = directory();
    await expect(
      findDirectoryUsersByEmail(db, { actorSub: "missing", emails: ["alice@example.com"] }),
    ).resolves.toEqual({ ok: false, code: "forbidden" });
    for (const emails of [undefined, "alice@example.com", [1]] as unknown[]) {
      await expect(
        findDirectoryUsersByEmail(db, { actorSub: "member", emails: emails as string[] }),
      ).resolves.toEqual({ ok: false, code: "invalid_emails" });
    }
  });

  it("caps one call and keeps each query within D1's bound-variable limit", async () => {
    const { db, boundValues } = directory();
    const emails = Array.from({ length: MAX_DIRECTORY_EMAILS }, (_, i) => `u${i}@example.com`);
    await expect(findDirectoryUsersByEmail(db, { actorSub: "member", emails })).resolves.toEqual({
      ok: true,
      users: [],
    });
    expect(Math.max(...boundValues)).toBeLessThanOrEqual(100);
    await expect(
      findDirectoryUsersByEmail(db, { actorSub: "member", emails: [...emails, "x@example.com"] }),
    ).resolves.toEqual({ ok: false, code: "too_many_emails" });
  });
});

describe("searchDirectoryUsers", () => {
  it("lets organizers and admins search names and addresses", async () => {
    const { db } = directory();
    const alice = { name: "Alice", email: "alice@example.com", image: ALICE_IMAGE };
    for (const actorSub of ["organizer", "admin"]) {
      await expect(searchDirectoryUsers(db, { actorSub, query: " ALI " })).resolves.toEqual({
        ok: true,
        users: [alice],
      });
    }
    await expect(
      searchDirectoryUsers(db, { actorSub: "organizer", query: "carol@" }),
    ).resolves.toMatchObject({ ok: true, users: [{ name: "Carol" }] });
  });

  it("refuses everyone else, whatever the caller checked", async () => {
    const { db } = directory();
    for (const actorSub of ["member", "pending", "outsider", "missing", ""]) {
      await expect(
        searchDirectoryUsers(db, { actorSub, query: "alice" }),
        actorSub,
      ).resolves.toEqual({ ok: false, code: "forbidden" });
    }
  });

  it("matches LIKE wildcards literally", async () => {
    const { db } = directory();
    const search = (query: string) => searchDirectoryUsers(db, { actorSub: "organizer", query });
    await expect(search("%")).resolves.toMatchObject({ ok: true, users: [{ name: "Bob 100%" }] });
    for (const query of ["_", "\\"]) {
      await expect(search(query), query).resolves.toEqual({ ok: true, users: [] });
    }
  });

  it("answers an empty query with no users and refuses an overlong one", async () => {
    const { db } = directory();
    await expect(searchDirectoryUsers(db, { actorSub: "organizer", query: "  " })).resolves.toEqual(
      { ok: true, users: [] },
    );
    for (const query of [undefined, "a".repeat(MAX_DIRECTORY_QUERY_LENGTH + 1)]) {
      await expect(
        searchDirectoryUsers(db, { actorSub: "organizer", query: query as string }),
      ).resolves.toEqual({ ok: false, code: "invalid_query" });
    }
  });
});

it("reports a database failure as internal_error and logs its cause", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const failure = { ok: false, code: "internal_error" };
  await expect(
    listDirectoryMembers(brokenDb, { actorSub: "member", chapterIds: [1] }),
  ).resolves.toEqual(failure);
  await expect(
    findDirectoryUsersByEmail(brokenDb, { actorSub: "member", emails: ["a@example.com"] }),
  ).resolves.toEqual(failure);
  await expect(
    searchDirectoryUsers(brokenDb, { actorSub: "organizer", query: "a" }),
  ).resolves.toEqual(failure);
  expect(log).toHaveBeenCalledTimes(3);
});
