import { forwardDeprecatedAlias } from "~/features/oauth/deprecated-endpoints.server";
import type { Route } from "./+types/userinfo.compat";

export function loader({ request, context }: Route.LoaderArgs) {
  return forwardDeprecatedAlias(context.cloudflare.env, request, "/api/auth/oauth2/userinfo");
}

export function action({ request, context }: Route.ActionArgs) {
  return forwardDeprecatedAlias(context.cloudflare.env, request, "/api/auth/oauth2/userinfo");
}
