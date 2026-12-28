import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { MAX_AVATAR_USER_IDS, listUserAvatarsByIds } from "./avatars.server";

function createDb() {
  const raw = new DatabaseSync(":memory:");
  const variableCounts: number[] = [];
  raw.exec(`
    CREATE TABLE "user" (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, image TEXT);
    INSERT INTO "user" (id, name, email, image) VALUES
      ('u-a', 'Alice', 'alice@example.com', 'https://lh3.googleusercontent.com/a/alice=s96-c'),
      ('u-b', 'Bob', 'bob@example.com', 'https://lh3.googleusercontent.com/a/bob=s96-c'),
      ('u-null', 'Carol', 'carol@example.com', NULL),
      ('u-blank', 'Dave', 'dave@example.com', '  '),
      ('u-http', 'Eve', 'eve@example.com', 'http://example.com/a.png'),
      ('u-js', 'Frank', 'frank@example.com', 'javascript:alert(1)'),
      ('u-creds', 'Grace', 'grace@example.com', 'https://user:pass@example.com/a.png');
  `);
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: string[]) => {
        variableCounts.push(values.length);
        return { all: async () => ({ results: raw.prepare(sql).all(...values) }) };
      },
    }),
  } as unknown as D1Database;
  return { db, variableCounts };
}

describe("listUserAvatarsByIds", () => {
  it("returns only the ID and image of the requested users", async () => {
    const { db } = createDb();
    expect(await listUserAvatarsByIds(db, { userIds: ["u-a", "u-a", "u-unknown"] })).toEqual({
      ok: true,
      avatars: [{ userId: "u-a", image: "https://lh3.googleusercontent.com/a/alice=s96-c" }],
    });
  });

  it("omits users without a safe HTTPS image", async () => {
    const { db } = createDb();
    const userIds = ["u-null", "u-blank", "u-http", "u-js", "u-creds"];
    expect(await listUserAvatarsByIds(db, { userIds })).toEqual({ ok: true, avatars: [] });
  });

  it("queries at most 50 IDs at a time and none for an empty list", async () => {
    const { db, variableCounts } = createDb();
    expect(await listUserAvatarsByIds(db, { userIds: [] })).toEqual({ ok: true, avatars: [] });
    expect(variableCounts).toEqual([]);

    const filler = Array.from({ length: 118 }, (_, index) => `u-${index}`);
    const result = await listUserAvatarsByIds(db, { userIds: ["u-a", ...filler, "u-b"] });
    expect(result.ok && result.avatars.map((avatar) => avatar.userId)).toEqual(["u-a", "u-b"]);
    expect(variableCounts).toEqual([50, 50, 20]);
  });

  it("rejects malformed and oversized lists", async () => {
    const { db } = createDb();
    for (const input of [undefined, {}, { userIds: "u-a" }, { userIds: [1] }]) {
      expect(await listUserAvatarsByIds(db, input as never)).toEqual({
        ok: false,
        code: "invalid_user_ids",
      });
    }
    const userIds = Array.from({ length: MAX_AVATAR_USER_IDS + 1 }, (_, index) => `u-${index}`);
    expect(await listUserAvatarsByIds(db, { userIds })).toEqual({
      ok: false,
      code: "too_many_user_ids",
    });
  });

  it("reports database failures as internal_error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const db = {
      prepare() {
        throw new Error("D1 connection lost");
      },
    } as unknown as D1Database;
    expect(await listUserAvatarsByIds(db, { userIds: ["u-a"] })).toEqual({
      ok: false,
      code: "internal_error",
    });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
