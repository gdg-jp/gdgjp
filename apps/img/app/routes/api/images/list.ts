import { loadGalleryPageResponse } from "~/features/images/gallery-page.server";
import type { Route } from "./+types/list";

export function loader({ context, request }: Route.LoaderArgs) {
  return loadGalleryPageResponse(context.cloudflare.env, request);
}
