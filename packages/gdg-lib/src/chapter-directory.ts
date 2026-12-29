export type DirectoryChapter = {
  id: number;
  slug: string;
  name: string;
  kind: "gdg" | "gdgoc";
  region: string;
};

type AccountsBinding = {
  ACCOUNTS_URL: string;
  ACCOUNTS: { fetch: (input: string, init?: RequestInit) => Promise<Response> };
};

export async function fetchChapterDirectory(
  env: AccountsBinding,
  query = "",
): Promise<DirectoryChapter[]> {
  const url = new URL("/api/chapters/directory", env.ACCOUNTS_URL);
  if (query) url.searchParams.set("q", query);
  const response = await env.ACCOUNTS.fetch(url.toString(), {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`accounts chapter directory returned ${response.status}`);
  const payload = (await response.json()) as { chapters?: unknown } | null;
  if (!Array.isArray(payload?.chapters)) {
    throw new Error("accounts chapter directory returned an invalid payload");
  }
  return payload.chapters.flatMap((entry: unknown) => {
    const chapter = parseDirectoryChapter(entry);
    if (!chapter) console.error("accounts chapter directory returned a malformed chapter");
    return chapter ?? [];
  });
}

function parseDirectoryChapter(entry: unknown): DirectoryChapter | null {
  if (!entry || typeof entry !== "object") return null;
  const { id: rawId, slug, name, kind, region } = entry as Record<string, unknown>;
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (typeof slug !== "string" || typeof name !== "string" || typeof region !== "string") {
    return null;
  }
  if (kind !== "gdg" && kind !== "gdgoc") return null;
  return { id, slug, name, kind, region };
}
