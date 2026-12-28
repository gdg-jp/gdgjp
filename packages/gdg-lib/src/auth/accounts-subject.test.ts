import { DatabaseSync } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it } from "vitest";
import { findAccountsSubject } from "./accounts-subject";

function userDb(): D1Database {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE "user" (id TEXT PRIMARY KEY, oidc_subject TEXT);
    INSERT INTO "user" VALUES ('linked', 'accounts-sub'), ('unlinked', NULL), ('blank', '');
  `);
  return {
    prepare: (sql: string) => ({
      bind: (...params: string[]) => ({
        first: async () => raw.prepare(sql).get(...params) ?? null,
      }),
    }),
  } as unknown as D1Database;
}

describe("findAccountsSubject", () => {
  it("returns the Accounts sub of a linked local user", async () => {
    expect(await findAccountsSubject(userDb(), "linked")).toBe("accounts-sub");
  });

  it.each(["unlinked", "blank", "missing"])("returns null for the %s user", async (id) => {
    expect(await findAccountsSubject(userDb(), id)).toBeNull();
  });
});
