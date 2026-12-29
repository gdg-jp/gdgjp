import { runAuthHandler } from "~/features/auth/auth.server";
import { parseBasicCredentials } from "~/features/oauth/basic-credentials";

const DEPRECATED_SINCE = Date.UTC(2026, 11, 28) / 1000;

type ProviderEndpoint =
  | "/api/auth/oauth2/authorize"
  | "/api/auth/oauth2/token"
  | "/api/auth/oauth2/userinfo";

export async function forwardDeprecatedAlias(
  env: Env,
  request: Request,
  successor: ProviderEndpoint,
  onTimeout?: () => Response,
): Promise<Response> {
  const url = new URL(request.url);
  url.pathname = successor;
  return markDeprecated(
    request,
    await runAuthHandler(env, new Request(url, request), onTimeout),
    successor,
  );
}

export function markDeprecated(request: Request, response: Response, successor: string): Response {
  const url = new URL(request.url);
  console.warn("Deprecated Accounts endpoint called", {
    method: request.method,
    path: url.pathname,
    successor,
    clientId:
      url.searchParams.get("client_id") ??
      parseBasicCredentials(request.headers.get("authorization"))?.clientId ??
      null,
    userAgent: request.headers.get("user-agent"),
  });
  const marked = new Response(response.body, response);
  marked.headers.set("Deprecation", `@${DEPRECATED_SINCE}`);
  marked.headers.append("Link", `<${successor}>; rel="successor-version"`);
  return marked;
}
