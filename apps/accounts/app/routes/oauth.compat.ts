import { forwardDeprecatedAlias } from "~/features/oauth/deprecated-endpoints.server";
import type { Route } from "./+types/oauth.compat";

export function action({ request, context }: Route.ActionArgs) {
  return forwardDeprecatedAlias(context.cloudflare.env, request, "/api/auth/oauth2/token");
}
