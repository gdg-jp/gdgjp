import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
}));

vi.mock("~/features/auth/auth.server", () => ({
  CHAPTERS_SCOPE: "https://gdgs.jp/scopes/chapters",
  CLI_SCOPE: "https://gdgs.jp/scopes/cli",
  requireUser: authMocks.requireUser,
}));

import {
  createDeveloperClient,
  getDeveloperClient,
  listDeveloperClients,
  requireDeveloperAccess,
} from "~/features/developer-apps/oauth-clients.server";

const user = {
  id: "user-1",
  email: "member@example.com",
  name: "Member",
  image: null,
  isAdmin: false,
};

const clientRow = {
  clientId: "client-1",
  name: "Example",
  uri: "https://example.com/",
  redirectUris: JSON.stringify(["https://example.com/callback"]),
  postLogoutRedirectUris: JSON.stringify(["https://example.com/signed-out"]),
  scopes: JSON.stringify(["openid", "email"]),
  disabled: 0,
  createdAt: "2026-07-16T00:00:00.000Z",
  updatedAt: "2026-07-16T00:00:00.000Z",
};

type Call = { sql: string; args: unknown[]; operation: "first" | "all" | "run" };

function testEnv(options?: {
  active?: boolean;
  ownedClient?: typeof clientRow | null;
  cliToken?: { userId: string; scopes: string } | null;
}) {
  const calls: Call[] = [];
  const active = options?.active ?? true;
  const ownedClient = options && "ownedClient" in options ? options.ownedClient : clientRow;
  const cliToken = options?.cliToken ?? null;

  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const statement = {
        bind(...values: unknown[]) {
          args = values;
          return statement;
        },
        async first() {
          calls.push({ sql, args, operation: "first" });
          if (sql.includes("FROM memberships")) return active ? { ok: 1 } : null;
          if (sql.includes("FROM oauthAccessToken")) return cliToken;
          if (sql.includes("FROM oauthClient")) return ownedClient;
          return null;
        },
        async all() {
          calls.push({ sql, args, operation: "all" });
          return { results: ownedClient ? [ownedClient] : [] };
        },
        async run() {
          calls.push({ sql, args, operation: "run" });
          return { meta: { changes: 1 } };
        },
      };
      return statement as D1PreparedStatement;
    },
  };

  const env = {
    DB: db as D1Database,
    TINYURL_CLIENT_ID: "tinyurl",
    WIKI_CLIENT_ID: "wiki",
    IMG_CLIENT_ID: "img",
    SCHEDULER_CLIENT_ID: "scheduler",
    SNS_CLIENT_ID: "sns",
    AGENTS_CLIENT_ID: "agents",
    PAY_CLIENT_ID: "pay",
  } as Env;
  return { env, calls };
}

beforeEach(() => {
  vi.clearAllMocks();
  authMocks.requireUser.mockResolvedValue(user);
});

async function sha256Base64Url(value: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function migratedEnv() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON");
  const directory = new URL("../../../migrations/", import.meta.url);
  for (const file of readdirSync(directory).sort()) {
    raw.exec(readFileSync(new URL(file, directory), "utf8"));
  }
  const statement = (sql: string, params: SQLInputValue[] = []) => ({
    bind: (...next: SQLInputValue[]) => statement(sql, next),
    first: async () => raw.prepare(sql).all(...params)[0] ?? null,
    run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...params).changes) } }),
  });
  raw.exec(`INSERT INTO chapters (id, slug, name, kind) VALUES (1, 'tokyo', 'Tokyo', 'gdg')`);
  raw.exec(`INSERT INTO "user" (id, name, email) VALUES ('user-1', 'Member', 'm@example.com')`);
  raw.exec(`INSERT INTO memberships (user_id, chapter_id, role, status)
    VALUES ('user-1', 1, 'member', 'active')`);
  const db = { prepare: (sql: string) => statement(sql) };
  return { raw, env: { DB: db } as unknown as Env };
}

describe("developer client access", () => {
  it("requires an active membership even for a super admin", async () => {
    authMocks.requireUser.mockResolvedValue({ ...user, isAdmin: true });
    const { env } = testEnv({ active: false });

    await expect(
      requireDeveloperAccess(env, new Request("https://accounts.example")),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("lists only rows bound to the authenticated owner", async () => {
    const { env, calls } = testEnv();
    const clients = await listDeveloperClients(env, new Request("https://accounts.example"));

    expect(clients).toHaveLength(1);
    const list = calls.find((call) => call.operation === "all");
    expect(list?.sql).toContain("WHERE userId = ?");
    expect(list?.args).toEqual([user.id]);
  });

  it("returns 404 for another developer's client and for a first-party client", async () => {
    const request = new Request("https://accounts.example");
    const { raw, env } = migratedEnv();
    raw.exec(`INSERT INTO "user" (id, name, email) VALUES ('user-2', 'Other', 'o@example.com')`);
    raw.exec(`INSERT INTO "oauthClient" (id, "clientId", "redirectUris", "userId") VALUES
      ('1', 'mine', '[]', 'user-1'),
      ('2', 'theirs', '[]', 'user-2'),
      ('3', 'tinyurl', '[]', NULL)`);

    await expect(getDeveloperClient(env, request, "mine")).resolves.toMatchObject({
      clientId: "mine",
    });
    for (const clientId of ["theirs", "tinyurl"]) {
      await expect(getDeveloperClient(env, request, clientId)).rejects.toMatchObject({
        status: 404,
      });
    }
  });

  it("creates a confidential PKCE client and returns its secret once", async () => {
    const { env, calls } = testEnv();

    const result = await createDeveloperClient(env, new Request("https://accounts.example"), {
      name: "Example",
      appUrl: "https://example.com/",
      redirectUris: ["https://example.com/callback"],
      scopes: ["openid", "email"],
    });

    expect(result.clientSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const insert = calls.find(
      (call) => call.operation === "run" && call.sql.includes("INSERT INTO oauthClient"),
    );
    expect(insert?.sql).toContain("skipConsent");
    expect(insert?.sql).toContain("enableEndSession");
    expect(insert?.sql).toContain("requirePKCE");
    expect(insert?.sql).toContain("client_secret_basic");
  });

  it("accepts a valid scoped gdg-cli bearer token", async () => {
    const { env, calls } = testEnv({
      cliToken: { userId: user.id, scopes: '["openid","https://gdgs.jp/scopes/cli"]' },
    });

    await listDeveloperClients(
      env,
      new Request("https://accounts.example", {
        headers: { Authorization: "Bearer cli-access-token" },
      }),
    );

    const tokenLookup = calls.find((call) => call.sql.includes("FROM oauthAccessToken"));
    expect(tokenLookup?.args).toContain(await sha256Base64Url("cli-access-token"));
    expect(tokenLookup?.args).not.toContain("cli-access-token");
    expect(tokenLookup?.args).toContain("gdg-cli");
  });

  it("rejects CLI tokens without the CLI scope", async () => {
    const { env } = testEnv({ cliToken: { userId: user.id, scopes: '["openid"]' } });

    const refusal = await listDeveloperClients(
      env,
      new Request("https://accounts.example", {
        headers: { Authorization: "Bearer cli-access-token" },
      }),
    ).catch((error: unknown) => error);
    expect(refusal).toMatchObject({ status: 401 });
    await expect((refusal as Response).json()).resolves.toEqual({ error: "invalid_token" });
    expect(authMocks.requireUser).not.toHaveBeenCalled();
  });
});

describe("createDeveloperClient on the migrated schema", () => {
  it("inserts an enabled client that asks its users for consent", async () => {
    authMocks.requireUser.mockResolvedValue(user);
    const { raw, env } = migratedEnv();

    const { client } = await createDeveloperClient(env, new Request("https://accounts.example"), {
      name: "Example",
      redirectUris: ["https://example.com/callback"],
    });

    expect(
      raw
        .prepare(
          `SELECT "userId", disabled, "skipConsent", "enableEndSession", "requirePKCE"
           FROM "oauthClient" WHERE "clientId" = ?`,
        )
        .get(client.clientId),
    ).toEqual({
      userId: "user-1",
      disabled: 0,
      skipConsent: 0,
      enableEndSession: 1,
      requirePKCE: 1,
    });
  });
});
