import { vendWorkspaceToken } from "~/features/google-workspace/token-vending.server";
import { markDeprecated } from "~/features/oauth/deprecated-endpoints.server";
import type { Route } from "./+types/api.agents.google-workspace-token";

export async function action(args: Route.ActionArgs) {
  return markDeprecated(
    args.request,
    await vendWorkspaceToken(args),
    "/api/google-workspace/v1/token",
  );
}
