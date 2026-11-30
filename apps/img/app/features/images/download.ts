import { delay } from "@gdgjp/gdg-lib/timing";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
};

export type DownloadTarget = { id: string; filename: string | null };

export function originalUrl(id: string): string {
  return `/${id}?f=original`;
}

export function downloadFilename(target: DownloadTarget, contentType: string | null): string {
  const name = target.filename?.trim();
  if (name && /\.[0-9A-Za-z]+$/.test(name)) return name;
  const mime = contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = EXTENSIONS[mime];
  const base = name || target.id;
  return extension ? `${base}.${extension}` : base;
}

async function downloadOne(target: DownloadTarget): Promise<void> {
  const res = await fetch(originalUrl(target.id));
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = downloadFilename(target, res.headers.get("Content-Type") ?? blob.type);
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    void delay(60_000).then(() => URL.revokeObjectURL(url));
  }
}

export async function downloadImages(targets: DownloadTarget[]): Promise<{ failed: number }> {
  let failed = 0;
  for (const target of targets) {
    try {
      await downloadOne(target);
    } catch {
      failed += 1;
    }
    await delay(250);
  }
  return { failed };
}
