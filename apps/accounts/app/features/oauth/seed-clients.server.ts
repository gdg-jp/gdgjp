import { CHAPTERS_SCOPE } from "~/features/auth/auth.server";

export interface ClientSpec {
  clientId: string;
  clientSecret: string;
  clientName: string;
  redirectUris: string[];
  requirePKCE: true;
  public: false;
  scopes: string[];
}

const SEEDED_SCOPES = ["openid", "email", "profile", "offline_access", CHAPTERS_SCOPE] as const;

export async function seedClients(env: Env): Promise<{ written: string[]; skipped: string[] }> {
  const written: string[] = [];
  const skipped: string[] = [];
  const now = new Date().toISOString();

  for (const spec of collectSpecs(env)) {
    if (!spec.clientSecret || spec.redirectUris.length === 0) {
      skipped.push(spec.clientId);
      continue;
    }
    const postLogoutRedirectUris = spec.redirectUris.map((uri) =>
      new URL("/signin", new URL(uri).origin).toString(),
    );
    await env.DB.prepare(
      `INSERT INTO oauthClient (
         id, clientId, clientSecret, disabled, skipConsent, enableEndSession,
         subjectType, scopes, createdAt, updatedAt, name, redirectUris,
         postLogoutRedirectUris, tokenEndpointAuthMethod, grantTypes,
         responseTypes, applicationType, public, type, requirePKCE
       ) VALUES (?, ?, ?, 0, 1, 1, 'public', ?, ?, ?, ?, ?, ?,
                 'client_secret_basic', ?, ?, 'web', ?, 'web', ?)
       ON CONFLICT(clientId) DO UPDATE SET
         clientSecret = excluded.clientSecret,
         disabled = 0,
         skipConsent = 1,
         enableEndSession = 1,
         scopes = excluded.scopes,
         updatedAt = excluded.updatedAt,
         name = excluded.name,
         redirectUris = excluded.redirectUris,
         postLogoutRedirectUris = excluded.postLogoutRedirectUris,
         tokenEndpointAuthMethod = excluded.tokenEndpointAuthMethod,
         grantTypes = excluded.grantTypes,
         responseTypes = excluded.responseTypes,
         applicationType = excluded.applicationType,
         public = excluded.public,
         requirePKCE = excluded.requirePKCE`,
    )
      .bind(
        crypto.randomUUID(),
        spec.clientId,
        await sha256Base64Url(spec.clientSecret),
        JSON.stringify(spec.scopes),
        now,
        now,
        spec.clientName,
        JSON.stringify(spec.redirectUris),
        JSON.stringify(postLogoutRedirectUris),
        JSON.stringify(["authorization_code", "refresh_token"]),
        JSON.stringify(["code"]),
        Number(spec.public),
        Number(spec.requirePKCE),
      )
      .run();
    written.push(spec.clientId);
  }
  return { written, skipped };
}

export function collectSpecs(env: Env): ClientSpec[] {
  const apps = [
    [
      "GDG Japan Links",
      env.TINYURL_CLIENT_ID,
      env.TINYURL_CLIENT_SECRET,
      env.TINYURL_REDIRECT_URLS,
    ],
    ["GDG Japan Wiki", env.WIKI_CLIENT_ID, env.WIKI_CLIENT_SECRET, env.WIKI_REDIRECT_URLS],
    ["GDG Japan Image", env.IMG_CLIENT_ID, env.IMG_CLIENT_SECRET, env.IMG_REDIRECT_URLS],
    [
      "GDG Japan Scheduler",
      env.SCHEDULER_CLIENT_ID,
      env.SCHEDULER_CLIENT_SECRET,
      env.SCHEDULER_REDIRECT_URLS,
    ],
    ["SNS Manager", env.SNS_CLIENT_ID, env.SNS_CLIENT_SECRET, env.SNS_REDIRECT_URLS],
    ["GDG Japan Agents", env.AGENTS_CLIENT_ID, env.AGENTS_CLIENT_SECRET, env.AGENTS_REDIRECT_URLS],
    ["GDG Japan Pay", env.PAY_CLIENT_ID, env.PAY_CLIENT_SECRET, env.PAY_REDIRECT_URLS],
    ["GDG Japan OST", env.OST_CLIENT_ID, env.OST_CLIENT_SECRET, env.OST_REDIRECT_URLS],
    ["GDG Japan Roster", env.ROSTER_CLIENT_ID, env.ROSTER_CLIENT_SECRET, env.ROSTER_REDIRECT_URLS],
    ["GDG Japan MC", env.MC_CLIENT_ID, env.MC_CLIENT_SECRET, env.MC_REDIRECT_URLS],
    ["GDG Japan Screen", env.SCREEN_CLIENT_ID, env.SCREEN_CLIENT_SECRET, env.SCREEN_REDIRECT_URLS],
    ["GDG Japan Deck", env.DECK_CLIENT_ID, env.DECK_CLIENT_SECRET, env.DECK_REDIRECT_URLS],
    [
      "GDG Japan Roulette",
      env.ROULETTE_CLIENT_ID,
      env.ROULETTE_CLIENT_SECRET,
      env.ROULETTE_REDIRECT_URLS,
    ],
    ["GDG Japan PR", env.PR_CLIENT_ID, env.PR_CLIENT_SECRET, env.PR_REDIRECT_URLS],
    ["GDG Japan MCP", env.MCP_CLIENT_ID, env.MCP_CLIENT_SECRET, env.MCP_REDIRECT_URLS],
    ["GDG Japan Meet", env.MEET_CLIENT_ID, env.MEET_CLIENT_SECRET, env.MEET_REDIRECT_URLS],
    [
      "GDG Japan Live Translate",
      env.LIVE_TRANSLATE_CLIENT_ID,
      env.LIVE_TRANSLATE_CLIENT_SECRET,
      env.LIVE_TRANSLATE_REDIRECT_URLS,
    ],
    ["Aizuchi", env.AIZUCHI_CLIENT_ID, env.AIZUCHI_CLIENT_SECRET, env.AIZUCHI_REDIRECT_URLS],
  ] as const;
  return apps.flatMap(([clientName, clientId, clientSecret, redirectUrls]) =>
    clientId && clientSecret
      ? [
          {
            clientId,
            clientSecret,
            clientName,
            redirectUris: (redirectUrls ?? "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            requirePKCE: true as const,
            public: false as const,
            scopes: [...SEEDED_SCOPES],
          },
        ]
      : [],
  );
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
