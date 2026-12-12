import { handleEphemeralTokenRequest } from "~/features/translation/ephemeral-token.server";
import type { Route } from "./+types/api.auth.ephemeral-token";

export async function loader() {
  return Response.json({ error: "POST メソッドのみ許可されています。" }, { status: 405 });
}

export async function action({ request, context }: Route.ActionArgs) {
  return handleEphemeralTokenRequest(context.cloudflare.env, request);
}
