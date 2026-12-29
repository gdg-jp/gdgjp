import { vendWorkspaceToken } from "~/features/google-workspace/token-vending.server";
import type { Route } from "./+types/api.google-workspace.v1.token";

export function action(args: Route.ActionArgs) {
  return vendWorkspaceToken(args);
}
