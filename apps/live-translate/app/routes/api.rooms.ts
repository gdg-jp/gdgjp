import { handleCreateRoom } from "~/features/transport/room-api.server";
import type { Route } from "./+types/api.rooms";

export async function loader() {
  return Response.json({ error: "POST メソッドのみ許可されています。" }, { status: 405 });
}

export async function action({ request, context }: Route.ActionArgs) {
  return handleCreateRoom(context.cloudflare.env, request);
}
