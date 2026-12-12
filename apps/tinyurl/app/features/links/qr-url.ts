const DEFAULT_QR_APP_URL = "https://qr.gdgs.jp";

export function buildQrAppUrl(
  targetUrl: string,
  qrAppUrl = DEFAULT_QR_APP_URL,
  title?: string | null,
): string {
  const base = qrAppUrl.trim() || DEFAULT_QR_APP_URL;
  const url = new URL("/", base);
  url.searchParams.set("text", targetUrl);
  const trimmedTitle = title?.trim();
  if (trimmedTitle) {
    url.searchParams.set("title", trimmedTitle);
  }
  return url.toString();
}
