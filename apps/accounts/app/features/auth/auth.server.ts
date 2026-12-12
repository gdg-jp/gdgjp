import { oauthProvider } from "@better-auth/oauth-provider";
import type { AuthUser } from "@gdgjp/gdg-lib";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import { listActiveChaptersForUser } from "~/features/memberships/repository.server";
import { refuseDeveloperClientResource } from "~/features/oauth/developer-client-resource.server";
import {
  grantRemovedDuringIssuance,
  inactiveIntrospection,
  introspectsDeveloperClientJwt,
  refuseDeveloperClientUserInfo,
} from "~/features/oauth/developer-client-tokens.server";

export const CHAPTERS_SCOPE = "https://gdgs.jp/scopes/chapters";
export const CLI_SCOPE = "https://gdgs.jp/scopes/cli";
export const CHAPTERS_CLAIM = "https://gdgs.jp/claims/chapters";
export const IS_ADMIN_CLAIM = "https://gdgs.jp/claims/is_admin";
export const CLIENT_CLAIM = "https://gdgs.jp/claims/client";
export const OAUTH_STATE_STORAGE = "cookie" as const;
export const SESSION_LOOKUP_TIMEOUT_MS = 5_000;
export const AUTH_HANDLER_TIMEOUT_MS = 10_000;
// Cloudflare always sets cf-connecting-ip as a single value; prefer it over
// multi-hop x-forwarded-for so rate-limit keys do not collapse to no-trusted-ip.
export const AUTH_IP_ADDRESS_HEADERS = ["cf-connecting-ip", "x-forwarded-for"] as const;

type AuthInstance = ReturnType<typeof buildAuth>;

let cached: { instance: AuthInstance; env: Env } | null = null;
const sessionUsers = new WeakMap<Request, Promise<AuthUser | null>>();

export function getAuth(env: Env): AuthInstance {
  if (cached?.env === env) return cached.instance;
  const instance = buildAuth(env);
  cached = { instance, env };
  return instance;
}

export function invalidateAuthCache(): void {
  cached = null;
}

export function warmAuth(env: Env): Promise<void> {
  return getAuth(env)
    .$context.then(() => undefined)
    .catch(() => {});
}

export function getSessionUser(env: Env, request: Request): Promise<AuthUser | null> {
  const pending = sessionUsers.get(request);
  if (pending) return pending;

  const lookup = loadSessionUser(env, request);
  sessionUsers.set(request, lookup);
  return lookup;
}

async function loadSessionUser(env: Env, request: Request): Promise<AuthUser | null> {
  const session = await withTimeout(
    getAuth(env).api.getSession({ headers: request.headers }),
    SESSION_LOOKUP_TIMEOUT_MS,
  ).catch((error: unknown) => {
    if (error instanceof SessionLookupTimeoutError) {
      invalidateAuthCache();
      console.warn("Session lookup exceeded timeout; invalidated auth cache");
      return null;
    }
    throw error;
  });
  if (!session) return null;
  const user = session.user as typeof session.user & { isAdmin?: boolean | null };
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image ?? null,
    isAdmin: user.isAdmin === true,
  };
}

export class SessionLookupTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Session lookup exceeded ${timeoutMs}ms`);
    this.name = "SessionLookupTimeoutError";
  }
}

export function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new SessionLookupTimeoutError(timeoutMs)), timeoutMs);
  });
  return Promise.race([operation, deadline]).finally(() => {
    if (timeout !== undefined) clearTimeout(timeout);
  });
}

export function authUnavailableResponse(): Response {
  return new Response("Service Temporarily Unavailable", {
    status: 503,
    headers: { "Retry-After": "5" },
  });
}

export async function withAuthTimeout<T>(operation: Promise<T>, onTimeout: () => T): Promise<T> {
  try {
    return await withTimeout(operation, AUTH_HANDLER_TIMEOUT_MS);
  } catch (error) {
    if (error instanceof SessionLookupTimeoutError) {
      invalidateAuthCache();
      console.warn("Auth operation exceeded timeout; invalidated auth cache");
      return onTimeout();
    }
    throw error;
  }
}

export async function runAuthHandler(
  env: Env,
  request: Request,
  onTimeout: () => Response = authUnavailableResponse,
): Promise<Response> {
  try {
    return await withAuthTimeout(handleAuthRequest(env, request), onTimeout);
  } catch (error) {
    const refusal = grantRemovedDuringIssuance(request, error);
    if (refusal) return refusal;
    console.error("Better Auth request failed", error);
    return new Response(null, { status: 500, statusText: "Internal Server Error" });
  }
}

async function handleAuthRequest(env: Env, request: Request): Promise<Response> {
  const refusal =
    (await refuseDeveloperClientResource(env, request)) ??
    (await refuseDeveloperClientUserInfo(env.DB, request));
  if (refusal) return refusal;
  const concealIntrospection = await introspectsDeveloperClientJwt(env.DB, request);
  const response = await getAuth(env).handler(request);
  return concealIntrospection && response.ok ? inactiveIntrospection() : response;
}

export async function requireUser(env: Env, request: Request): Promise<AuthUser> {
  const user = await getSessionUser(env, request);
  if (!user) throw new Response("Unauthorized", { status: 401 });
  return user;
}

export function trustedOAuthClientIds(env: Env): string[] {
  return [
    env.TINYURL_CLIENT_ID,
    env.WIKI_CLIENT_ID,
    env.IMG_CLIENT_ID,
    env.SCHEDULER_CLIENT_ID,
    env.SNS_CLIENT_ID,
    env.AGENTS_CLIENT_ID,
    env.PAY_CLIENT_ID,
    env.MCP_CLIENT_ID,
  ].filter(Boolean);
}

function buildAuth(env: Env) {
  const trustedClientIds = trustedOAuthClientIds(env);

  return betterAuth({
    baseURL: env.APP_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    onAPIError: { throw: true },
    advanced: {
      cookiePrefix: "gdgjp-accounts",
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: [...AUTH_IP_ADDRESS_HEADERS] },
    },
    user: {
      fields: {
        emailVerified: "email_verified",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
      additionalFields: {
        isAdmin: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
          fieldName: "is_admin",
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 14,
      cookieCache: { enabled: false },
    },
    account: {
      storeStateStrategy: OAUTH_STATE_STORAGE,
    },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
        redirectURI: `${trimTrailing(env.APP_URL)}/oauth/google/callback`,
      },
    },
    disabledPaths: ["/token"],
    plugins: [
      jwt({
        jwks: {
          keyPairConfig: { alg: "RS256", modulusLength: 2048 },
          rotationInterval: 60 * 60 * 24 * 30,
          gracePeriod: 60 * 60 * 24 * 30,
        },
        jwt: { issuer: trimTrailing(env.APP_URL) },
        disableSettingJwtHeader: true,
      }),
      oauthProvider({
        loginPage: "/signin",
        consentPage: "/oauth/consent",
        scopes: ["openid", "email", "profile", "offline_access", CHAPTERS_SCOPE, CLI_SCOPE],
        clientRegistrationDefaultScopes: ["openid"],
        clientRegistrationAllowedScopes: [
          "openid",
          "email",
          "profile",
          "offline_access",
          CHAPTERS_SCOPE,
          CLI_SCOPE,
        ],
        allowDynamicClientRegistration: false,
        allowUnauthenticatedClientRegistration: false,
        allowInsecureRedirectUri: (url) =>
          url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]",
        resourcePrivileges: () => false,
        clientPrivileges: async ({ user }) => {
          if (!user) return false;
          const membership = await env.DB.prepare(
            "SELECT 1 AS ok FROM memberships WHERE user_id = ? AND status = 'active' LIMIT 1",
          )
            .bind(user.id)
            .first<{ ok: number }>();
          return membership?.ok === 1;
        },
        advertisedMetadata: {
          claims_supported: [CHAPTERS_CLAIM, IS_ADMIN_CLAIM, CLIENT_CLAIM],
        },
        cachedTrustedClients: new Set<string>(trustedClientIds),
        accessTokenExpiresIn: 60 * 60,
        refreshTokenExpiresIn: 60 * 60 * 24 * 30,
        grantTypes: ["authorization_code", "refresh_token"],
        silenceWarnings: { oauthAuthServerConfig: true, openidConfig: true },
        customUserInfoClaims: async ({ user, scopes, jwt }) => ({
          ...(grants(scopes, CHAPTERS_SCOPE) ? await chapterClaims(env.DB, user.id, user) : {}),
          ...(await clientClaim(env.DB, jwt)),
        }),
        customIdTokenClaims: async ({ user, scopes }) => ({
          ...standardClaimsForIdToken(user, scopes),
          ...(grants(scopes, CHAPTERS_SCOPE) ? await chapterClaims(env.DB, user.id, user) : {}),
        }),
      }),
    ],
  });
}

function standardClaimsForIdToken(
  user: Record<string, unknown>,
  scopes: readonly string[],
): Record<string, unknown> {
  const claims: Record<string, unknown> = {};
  if (grants(scopes, "email") && typeof user.email === "string") {
    claims.email = user.email;
    claims.email_verified = user.emailVerified === true;
  }
  if (grants(scopes, "profile")) {
    if (typeof user.name === "string") claims.name = user.name;
    if (typeof user.image === "string") claims.picture = user.image;
  }
  return claims;
}

async function chapterClaims(
  db: D1Database,
  userId: string,
  user: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const chapters = await listActiveChaptersForUser(db, userId);
  return {
    [CHAPTERS_CLAIM]: chapters.map((chapter) => ({
      chapterId: chapter.chapterId,
      chapterSlug: chapter.chapterSlug,
      role: chapter.role,
    })),
    [IS_ADMIN_CLAIM]: user.isAdmin === true,
  };
}

async function clientClaim(
  db: D1Database,
  jwt: Record<string, unknown> | undefined,
): Promise<Record<string, unknown>> {
  const id = typeof jwt?.client_id === "string" ? jwt.client_id : jwt?.azp;
  if (typeof id !== "string" || id.length === 0) return {};
  const client = await db
    .prepare(`SELECT "userId" IS NULL AS firstParty FROM "oauthClient" WHERE "clientId" = ?`)
    .bind(id)
    .first<{ firstParty: number }>();
  return client ? { [CLIENT_CLAIM]: { id, first_party: client.firstParty === 1 } } : {};
}

function grants(scopes: readonly string[], scope: string): boolean {
  return scopes.some((granted) => granted === scope);
}

function trimTrailing(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}
