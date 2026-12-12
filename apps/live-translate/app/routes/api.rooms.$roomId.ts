import { handleCloseRoom } from "~/features/transport/room-api.server";
import type { Route } from "./+types/api.rooms.$roomId";

export async function action({ request, params, context }: Route.ActionArgs) {
  return handleCloseRoom(context.cloudflare.env, request, params.roomId);
}
