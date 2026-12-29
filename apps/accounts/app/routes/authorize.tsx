import { buildSignInRedirect } from "~/features/auth/auth-redirect";
import { forwardDeprecatedAlias } from "~/features/oauth/deprecated-endpoints.server";
import type { Route } from "./+types/authorize";

export function loader({ request, context }: Route.LoaderArgs) {
  return forwardDeprecatedAlias(context.cloudflare.env, request, "/api/auth/oauth2/authorize", () =>
    buildSignInRedirect(request),
  );
}

export default function AuthorizeRoute() {
  return null;
}
