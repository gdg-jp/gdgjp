export type BasicCredentials = { clientId: string; clientSecret: string };

export function parseBasicCredentials(header: string | null): BasicCredentials | null {
  if (!header?.startsWith("Basic ")) return null;
  let decoded: string;
  try {
    decoded = atob(header.slice("Basic ".length).trim());
  } catch {
    return null;
  }
  const separator = decoded.indexOf(":");
  if (separator <= 0) return null;
  try {
    return {
      clientId: decodeFormUrlEncoded(decoded.slice(0, separator)),
      clientSecret: decodeFormUrlEncoded(decoded.slice(separator + 1)),
    };
  } catch {
    return null;
  }
}

function decodeFormUrlEncoded(value: string): string {
  return decodeURIComponent(value.replace(/\+/g, " "));
}
