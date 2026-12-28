import { CLI_SCOPE } from "~/features/auth/auth.server";
import { type AccessTokenGrant, findAccessToken } from "~/features/oauth/access-token.server";

export const CLI_CLIENT_ID = "gdg-cli";

export async function findCliToken(
  env: Env,
  authorization: string | null,
): Promise<AccessTokenGrant | null> {
  const grant = await findAccessToken(env.DB, authorization, CLI_CLIENT_ID);
  return grant?.scopes.includes(CLI_SCOPE) ? grant : null;
}
