import { createHash, randomBytes, randomUUID } from "node:crypto";
import { type APIRequestContext, expect, test } from "@playwright/test";
import {
  type SignedInUser,
  accountsDatabaseFromEnvironment,
  betterAuthSecret,
  createSignedInUser,
  deleteSignedInUser,
  execute,
  sqlString,
} from "./support/signed-in-user";

const ACCOUNTS_URL =
  process.env.E2E_ACCOUNTS_URL ?? `http://localhost:${process.env.CI ? 6173 : 5173}`;
const CLI_CLIENT_ID = "gdg-cli";
const SCOPES = JSON.stringify(["openid", "email", "offline_access", "https://gdgs.jp/scopes/cli"]);

const database = accountsDatabaseFromEnvironment();
let user: SignedInUser;

test.beforeAll(() => {
  user = createSignedInUser(database, ACCOUNTS_URL, betterAuthSecret());
});

test.afterAll(() => {
  if (user) deleteSignedInUser(database, user);
});

function issueCliLogin() {
  const accessToken = randomBytes(32).toString("base64url");
  const refreshToken = randomBytes(32).toString("base64url");
  const refreshId = randomUUID();
  const hash = (token: string) => sqlString(createHash("sha256").update(token).digest("base64url"));
  const created = sqlString(new Date().toISOString());
  const expires = sqlString(new Date(Date.now() + 60 * 60 * 1000).toISOString());
  const owner = `${sqlString(CLI_CLIENT_ID)}, ${sqlString(user.id)}`;
  execute(
    database,
    [
      `INSERT INTO "oauthRefreshToken" ("id", "token", "clientId", "userId", "expiresAt", "createdAt", "scopes") VALUES (${sqlString(refreshId)}, ${hash(refreshToken)}, ${owner}, ${expires}, ${created}, ${sqlString(SCOPES)});`,
      `INSERT INTO "oauthAccessToken" ("id", "token", "clientId", "userId", "refreshId", "expiresAt", "createdAt", "scopes") VALUES (${sqlString(randomUUID())}, ${hash(accessToken)}, ${owner}, ${sqlString(refreshId)}, ${expires}, ${created}, ${sqlString(SCOPES)});`,
    ].join(" "),
  );
  return { accessToken, refreshToken };
}

function identity(request: APIRequestContext, accessToken: string) {
  return request.get(`${ACCOUNTS_URL}/api/cli/v1/identity`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

function revoke(request: APIRequestContext, refreshToken: string) {
  return request.post(`${ACCOUNTS_URL}/api/auth/oauth2/revoke`, {
    form: { client_id: CLI_CLIENT_ID, token: refreshToken, token_type_hint: "refresh_token" },
  });
}

test("the CLI ends its login by revoking its refresh token", async ({ request }) => {
  const kept = issueCliLogin();
  const ended = issueCliLogin();
  expect((await identity(request, ended.accessToken)).status()).toBe(200);

  expect((await revoke(request, ended.refreshToken)).status()).toBe(200);

  expect((await identity(request, ended.accessToken)).status()).toBe(401);
  expect((await identity(request, kept.accessToken)).status()).toBe(200);
  const refreshed = await request.post(`${ACCOUNTS_URL}/api/auth/oauth2/token`, {
    form: {
      client_id: CLI_CLIENT_ID,
      grant_type: "refresh_token",
      refresh_token: ended.refreshToken,
    },
  });
  expect(refreshed.status()).toBe(400);
  expect(await refreshed.json()).toMatchObject({ error: "invalid_grant" });
});

test("deprecated aliases still answer and name their successor", async ({ request }) => {
  const login = issueCliLogin();
  const headers = { Authorization: `Bearer ${login.accessToken}` };

  const userinfo = await request.get(`${ACCOUNTS_URL}/userinfo`, { headers });
  expect(userinfo.status()).toBe(200);
  expect(await userinfo.json()).toMatchObject({ sub: user.id });
  expect(userinfo.headers().deprecation).toMatch(/^@\d+$/);
  expect(userinfo.headers().link).toContain('</api/auth/oauth2/userinfo>; rel="successor-version"');

  const logout = await request.post(`${ACCOUNTS_URL}/api/cli/logout`, { headers });
  expect(logout.status()).toBe(204);
  expect(logout.headers().link).toContain('</api/auth/oauth2/revoke>; rel="successor-version"');
  expect((await identity(request, login.accessToken)).status()).toBe(401);
});
