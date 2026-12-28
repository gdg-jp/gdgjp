import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { findAccessToken } from "./access-token.server";

const FUTURE = "2999-01-01T00:00:00.000Z";
const PAST = "2020-01-01T00:00:00.000Z";

function database() {
  const raw = new DatabaseSync(":memory:");
  const migrations = new URL("../../../migrations/", import.meta.url);
  for (const file of readdirSync(migrations).sort()) {
    if (file.endsWith(".sql")) raw.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  raw.exec(`INSERT INTO "user" (id, name, email) VALUES ('user-1', 'User', 'u@example.com');
    INSERT INTO "oauthClient" (id, "clientId", "redirectUris") VALUES
      ('app', 'app', '[]'), ('other', 'other', '[]');`);
  const issue = (token: string, row: Record<string, SQLInputValue> = {}) => {
    const values = {
      id: token,
      token: createHash("sha256").update(token).digest("base64url"),
      clientId: "app",
      userId: "user-1",
      expiresAt: FUTURE,
      createdAt: PAST,
      scopes: '["openid"]',
      revoked: null,
      ...row,
    };
    raw
      .prepare(
        `INSERT INTO "oauthAccessToken"
           (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes, revoked)
         VALUES (:id, :token, :clientId, :userId, :expiresAt, :createdAt, :scopes, :revoked)`,
      )
      .run(values);
  };
  const statement = (sql: string, params: SQLInputValue[] = []) => ({
    bind: (...next: SQLInputValue[]) => statement(sql, next),
    first: async () => raw.prepare(sql).get(...params) ?? null,
  });
  const db = { prepare: (sql: string) => statement(sql) } as unknown as D1Database;
  return { db, issue };
}

describe("findAccessToken", () => {
  it("returns the grant behind a current Bearer token", async () => {
    const { db, issue } = database();
    issue("live");
    for (const authorization of ["Bearer live", "bearer live"]) {
      await expect(findAccessToken(db, authorization, "app")).resolves.toEqual({
        id: "live",
        userId: "user-1",
        refreshId: null,
        scopes: ["openid"],
      });
    }
  });

  it("refuses a header that is not exactly one Bearer token", async () => {
    const { db, issue } = database();
    issue("live");
    for (const authorization of [
      null,
      "",
      "live",
      "Bearer ",
      "Basic live",
      "Bearer live extra",
      "x Bearer live",
    ]) {
      await expect(
        findAccessToken(db, authorization, "app"),
        String(authorization),
      ).resolves.toBeNull();
    }
  });

  it("refuses an unknown, expired, revoked, userless or foreign token", async () => {
    const { db, issue } = database();
    issue("expired", { expiresAt: PAST });
    issue("revoked", { revoked: PAST });
    issue("userless", { userId: null });
    issue("foreign", { clientId: "other" });
    for (const token of ["unknown", "expired", "revoked", "userless", "foreign"]) {
      await expect(findAccessToken(db, `Bearer ${token}`, "app"), token).resolves.toBeNull();
    }
  });

  it("grants no scope from a malformed scope column", async () => {
    const { db, issue } = database();
    for (const [index, [stored, scopes]] of [
      ['["openid", 1, null]', ["openid"]] as const,
      ['"openid"', []] as const,
      ["openid", []] as const,
    ].entries()) {
      issue(`token-${index}`, { scopes: stored });
      await expect(
        findAccessToken(db, `Bearer token-${index}`, "app"),
        stored,
      ).resolves.toMatchObject({ scopes });
    }
  });

  it("lets a database failure through", async () => {
    const db = {
      prepare() {
        throw new Error("D1 connection lost");
      },
    } as unknown as D1Database;
    await expect(findAccessToken(db, "Bearer live", "app")).rejects.toThrow("D1 connection lost");
  });
});
