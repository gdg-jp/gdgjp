# Accounts architecture

| Responsibility | Location |
| --- | --- |
| React Router URLs and HTTP entrypoints | `app/routes.ts`, `app/routes/` |
| Composed screens and their loader/action/meta exports | `app/routes/<domain>/` |
| Composed application layouts and navigation | `app/layouts/` |
| Domain-free reusable visual primitives | `app/components/` (brand mark, page heading, locale and theme controls) |
| Better Auth provider, sessions, redirects and runtime initialization; `runAuthHandler` is the single entry into Better Auth, which throws unexpected errors (`onAPIError.throw`) for it to answer | `app/features/auth/` |
| Device grants, CLI bearer tokens, deprecated endpoint aliases, trusted-client seeding, consent, users' connected apps, the developer-client resource refusal (including codes that store a resource), and refusing developer-client JWTs at UserInfo and introspection | `app/features/oauth/` |
| Developer OAuth client ownership, validation and management | `app/features/developer-apps/` |
| Chapter directory, regional classification and chapter administration | `app/features/chapters/` |
| Membership queries, atomic mutations, requests and chapter management | `app/features/memberships/` |
| `DirectoryService` RPC: chapter members, lookup by email, user search, and the actor checks for each (`meet-directory.server.ts` adapts it to the old Meet-only RPC) | `app/features/directory/` |
| User lookup and super-admin user management | `app/features/users/` |
| Onboarding policy, skip cookie and chapter selection wizard | `app/features/onboarding/` |
| Organizer-issued chapter invite links and invite acceptance | `app/features/invites/` |
| Account dashboard | `app/features/dashboard/` |
| Membership email notifications | `app/features/notifications/` |
| Independent Google Workspace OAuth linking, encryption and token vending | `app/features/google-workspace/` |
| Shared crypto, typed request/data boundaries and localization | `app/lib/` |
| Worker fetch boundary and initial trusted-client setup; it reads any request body the route left unread before answering (`app/lib/unread-body.server.ts`), because under `wrangler dev` the next request could otherwise hang | `workers/app.ts` |
| Database evolution | `migrations/` (`schema.sql` is generated) |

- Frontend code has three categories: reusable domain-free primitives in `app/components/`, domain widgets in `app/features/<domain>/components/`, and composed screens directly in `app/routes/<domain>/`. Shared application layouts live in `app/layouts/`.
- Domain route modules compose screens and connect their generated framework arguments to feature request handlers. They retain the public URL, HTTP response, metadata and route-export contracts.
- Each feature owns its server code, client-safe types, widgets and unit tests. Screens compose these features beneath routes. Import concrete modules; do not add compatibility re-export facades.
- D1 queries are split by chapter, membership and user responsibility. Membership mutations keep atomic last-organizer checks in `mutations.server.ts`; joined-row mapping is server-only. Chapter/membership types remain client-safe.
- Feature request handlers use `lib/route-args.ts` to retain the typed Cloudflare application context. Domain widgets infer serialized data through `lib/route-data.ts`; route screens retain their generated `+types` contract.
- `.server.ts` modules may be imported by UI only with `import type`. Lower-level widgets do not depend on screens. Features never import routes, and runtime imports are acyclic.
- `app/architecture.test.ts` enforces these placement/import boundaries. Existing adjacent tests cover OAuth authorization, device grants, membership safeguards, Workspace encryption/token vending and route behavior.
