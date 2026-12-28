import { listActiveChaptersForUser } from "~/features/memberships/repository.server";
import { findCliToken } from "~/features/oauth/cli-token.server";
import { getUserById } from "~/features/users/repository.server";
import type { components } from "../../openapi/types.generated";
import type { Route } from "./+types/api.cli.v1.identity";

type CliIdentity = components["schemas"]["CliIdentity"];

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.cloudflare;
  const grant = await findCliToken(env, request.headers.get("authorization"));
  if (!grant) return unauthorized();

  const user = await getUserById(env.DB, grant.userId);
  if (!user) return unauthorized();

  const body: CliIdentity = {
    user,
    chapters: await listActiveChaptersForUser(env.DB, grant.userId),
  };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}

function unauthorized(): Response {
  return Response.json(
    { error: "invalid_token" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
