# Staging environments

Three staging slots, `stg-1`, `stg-2`, and `stg-3`, run every Cloudflare Worker in
[the deploy target list](../../.github/scripts/changed-workspaces.mjs), including
`live-checkin`, plus a Vercel preview of `tinyurl-gateway`. Each slot runs production
code paths on a copy of production data. Its hostnames, secrets, external accounts, and
every resource that holds state are its own.

| Production | Slot `stg-N` |
| --- | --- |
| `accounts.gdgs.jp`, `wiki.gdgs.jp`, ... | `accounts.stgN.gdgs.jp`, `wiki.stgN.gdgs.jp`, ... |
| `gdgs.jp` (website) | `stgN.gdgs.jp` |
| Worker `gdgjp-x` | Worker `gdgjp-x-stg-N` |
| D1, KV, R2, queue, workflow, AI Search, and Analytics Engine names | the same name with `-stg-N` appended |

Hostnames come from the production Worker's live custom domains and routes, or from the
Worker's own `routes` when production does not have it yet. Vars come
from the built Worker config with `gdgs.jp` URLs moved into the slot, and every staging
Worker has the var `STAGING_SLOT`. OAuth scope and claim URIs under
`https://gdgs.jp/scopes/` and `/claims/` are identifiers and are not rewritten. Cron
triggers run as in production. A service binding to a Worker without a staging copy
stops the deploy instead of reaching production.

## Deploying a pull request

Add the label `E-deploy-stg1`, `E-deploy-stg2`, or `E-deploy-stg3` to a pull request from
this repository. [The Staging workflow](../../.github/workflows/staging.yml) builds and
bundles every Worker from the PR head in a job without secrets, then deploys that output
from a job that runs only `main`'s scripts and tools. Migrations run after each Worker
deploy, as in production. The deploy then runs `apps/accounts/e2e/rp-sign-in.spec.ts`
against all fourteen first-party relying parties in the slot. The workflow removes the
label when it finishes, comments on the PR, and records a GitHub deployment for
environment `stg-N`.

A slot runs `main` by default. Pushes to `main` redeploy every slot whose latest
deployment is not a PR. Closing a PR returns its slots to `main`. Fork PRs are ignored.

## What a pull request adds

The build job writes `.staging-manifest.json` from the PR's own deploy target list and
each app's `.dev.vars.example`. The deploy job reads it as data only: it adds Cloudflare
apps that `main` does not list yet, whose names and directories it validates, and the
secret names each app declares. Neither changes which scripts run.

- **A new Worker** deploys with hosts from its `routes`. It has no production secrets or
  vars to copy, so its secrets come from the names in its `.dev.vars.example` that are not
  `[vars]`, classified as below. A declared name without a rule is skipped with a warning.
- **A new D1 database or KV namespace** is created empty, and migrations run on it. A KV
  namespace without a production copy is named `<worker>-<binding>-stg-N`. The nightly
  sync skips resources production does not have yet. To start a new database with data,
  add `apps/<app>/staging-seeds/<database name>.sql`; it runs once, after migrations, on a
  database the deploy created or rebuilt empty.
- **A new first-party client** of Accounts (`<APP>_CLIENT_SECRET` with `<APP>_CLIENT_ID` and
  `<APP>_REDIRECT_URLS`) gets an `oauthClient` row in the slot after the deploy, when the
  slot's copy has none. Its secret is derived as below, so the relying party can sign in.

## Migrations that change

Each slot database records, in `_staging_migrations`, the SHA-256 of every migration file
it has applied. Before deploying, the slot compares that record and `d1_migrations` with
the ref's migration files. A migration that was applied and has since changed (a PR edited
it, or the slot moves to a ref with a different version) or that the ref does not have (a
PR's migration after the slot returns to `main`) rebuilds that database: from a fresh
production export when production has the database, otherwise empty. Data written in the
slot is lost, and the export briefly blocks the production database as the nightly sync
does. A migration applied before the slot kept a record is trusted at its current
content.

## Production can only be deployed from main

Cloudflare and Vercel deploy credentials exist only as secrets of the `Production` and
`staging` GitHub environments. Both environments accept only protected branches, so a
workflow on any other branch cannot read them. Staging runs on `pull_request_target`:
the workflow definition and the deploying job come from `main`, and the PR's code only
runs in the build job, which has no secrets and a read-only token. Even there it runs only
inside a `docker run` container: that job shares `main`'s Actions cache scope, and code on
the runner itself could read the runner's cache token and plant an entry that a later
`main` job restores. The checkout keeps no credentials, and the job sets up no Node or
cache on the runner. The deploy step receives `STAGING_ROOT_SECRET`, the Cloudflare token,
and the `STAGING_EXT__*` secrets it names, never the repository's other secrets. The
deploy job removes `.env*`, `.dev.vars*`, and `.vercel` from the PR's output and invokes
`main`'s Wrangler with generated configs whose names all end in `-stg-N`.

Cloudflare API tokens cannot be limited to some Workers, so the staging token could
deploy production Workers. Only reviewed code on `main` ever holds it. Changes under
`.github/` and `scripts/staging/` require the code owner's approval.

## Who can reach a slot

Every slot sits behind Cloudflare Access (team domain `gdgjp.cloudflareaccess.com`,
Zero Trust Free). One self-hosted application per slot covers `*.stgN.gdgs.jp` and
`stgN.gdgs.jp`. A browser must sign in with GitHub and belong to the `gdg-jp`
organization before any staging Worker runs, so a PR whose own authentication is broken
still cannot expose the copied data to the internet. The staging deploy's sign-in E2E
passes with the `gdgjp-staging-e2e` service token (`STAGING_ACCESS_CLIENT_ID` and
`STAGING_ACCESS_CLIENT_SECRET` in the `staging` environment).

Free plan seats are consumed only by people who sign in, and a seat is released after a
month without sign-in. Past 50 concurrent users the plan must move to Standard.

Access does not change Worker-to-Worker traffic over service bindings, which carries all
relying-party OIDC calls and the Wiki and SNS directory lookups. Clients outside
Cloudflare (the CLI, the OCI runner, Vercel's tinyurl-gateway, Google Pub/Sub pushes) cannot
reach a slot without a service token.

`node scripts/staging/access.mjs` (re)creates the GitHub identity provider, the service
token, and the three applications. It needs `CLOUDFLARE_ACCESS_API_TOKEN` (Access apps,
service tokens, and identity providers edit), `CLOUDFLARE_ACCOUNT_ID`, and the GitHub OAuth
App credentials `STAGING_ACCESS_GITHUB_CLIENT_ID` and `STAGING_ACCESS_GITHUB_CLIENT_SECRET`
(app "GDG Japan Staging Access" in the gdg-jp organization). It writes a new service token to
GitHub only when it creates one; pass `--rotate-service-token` to replace it.

## Secrets

Staging never receives a production secret. [scripts/staging/secrets.mjs](../../scripts/staging/secrets.mjs)
classifies every production secret name; the deploy stops on a name without a rule.

- **Internal** secrets (session signing, OAuth client secrets, encryption keys, runner and
  service tokens) are derived per slot from `STAGING_ROOT_SECRET` with HMAC-SHA256. Both
  ends of a pair, such as Accounts' `WIKI_CLIENT_SECRET` and Wiki's `IDP_CLIENT_SECRET`,
  derive the same value. The sync stores matching client secret hashes in the slot's
  Accounts database. Nobody needs to see or rotate these values.
- **External** credentials (Google, X, Discord, Resend, Gemini, connpass and Luma bots,
  Vercel, Cloudflare Realtime) come from staging-owned accounts. Store each as a `staging`
  environment secret named `STAGING_EXT__<WORKER>__<NAME>`, for example
  `STAGING_EXT__ACCOUNTS__GOOGLE_CLIENT_SECRET`, and add the same name to the `env` of the
  deploy step in [staging-deploy.yml](../../.github/workflows/staging-deploy.yml). The same
  prefix overrides a var, such as `STAGING_EXT__ACCOUNTS__GOOGLE_CLIENT_ID`. A missing
  external value leaves that integration unconfigured and prints a warning naming the
  secret to set.

Encrypted values copied from production cannot be decrypted with staging keys, which is
intended.

## Data

[The nightly sync](../../.github/workflows/staging-sync.yml) runs at 03:00 JST. It exports
each production D1 database once and recreates every slot's database from that export,
copies KV namespaces, and copies R2 objects with their metadata through a temporary
Worker. It then redeploys each slot's current ref so a PR's migrations run on fresh data.
FTS5 virtual tables are copied row by row because `wrangler d1 export` cannot export them.

Credentials in the copy are removed in the same import, before any staging Worker can
read them: Accounts sessions, OAuth access and refresh tokens, JWKS signing keys,
social-account tokens, every relying party's `oidc_session`, stored Google, X, and Discord
tokens, push tokens, and encrypted webhooks. [scripts/staging/scrub.mjs](../../scripts/staging/scrub.mjs)
lists each credential-like column and whether it is removed or kept. A new column whose
name looks like a credential stops the sync until it is classified. The MCP OAuth,
connpass session, and agent KV namespaces are not copied.

Wiki's AI Search index is rebuilt in the slot: the sync clears `knowledge_items`, and the
hourly cron pushes every page to the slot's namespace.

Durable Object storage (Wiki collaboration documents and source imports, Screen stages,
OST boards, MC rooms, and Deck rooms) is copied through each app's `StagingSnapshot`
entrypoint after the slot is redeployed. A temporary Worker binds to the production and staging entrypoints, so the
copy never passes through a public URL; import refuses to run without `STAGING_SLOT`.
Objects are found by the names the app derives from its D1 rows, so a room whose name no
longer appears there is not copied. Agent's `PendingSweeper` holds only an alarm that
replies to real Discord and Chat users, so it is not copied.

`wrangler d1 export` makes the production database briefly unavailable. That is why the
sync is a nightly batch, not part of each PR deploy.

## People in the copied data

Staging-owned accounts keep side effects out of production, but the copied data still
holds real people's addresses. Two channels could reach them, and the slot closes both:

- Email: Accounts and Pay send from `onboarding@resend.dev`. With a Resend account that
  has no verified domain, Resend delivers only to the account owner.
- Calendar invitations: Meet sets `CALENDAR_SEND_UPDATES=none`, so Google creates the
  events without emailing attendees.

Discord, X, and connpass actions need the staging bot or account to be a member of the
target guild or group, which production data does not grant.

## Setup

1. Set the repository variable `STAGING_ENABLED` to `true`. The workflows are inert until then.
2. Create staging external accounts and store their credentials as `STAGING_EXT__*`
   secrets in the `staging` environment. Start with a Google OAuth client for Accounts
   sign-in, with redirect URIs `https://accounts.stg{1,2,3}.gdgs.jp/oauth/google/callback`.

## Commands

Run from the repository root with `CLOUDFLARE_API_TOKEN` or a `wrangler login` session.
`deploy`, `sync`, and `e2e-env` also need `STAGING_ROOT_SECRET`.

```sh
node scripts/staging/staging.mjs build
node scripts/staging/staging.mjs provision --slot stg-1
node scripts/staging/staging.mjs plan --slot stg-1
node scripts/staging/staging.mjs sync --slot stg-1
node scripts/staging/staging.mjs deploy --slot stg-1 [--apps accounts,tinyurl]
node scripts/staging/staging.mjs hosts --slot stg-1
```

`plan` prints the rewritten Worker configs without deploying them. The rewrite rejects any
non-empty binding type it does not know how to isolate, so a new binding kind needs a
rule in `scripts/staging/lib.mjs` before it can reach staging.
