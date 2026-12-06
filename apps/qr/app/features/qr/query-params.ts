import type { QrTab } from "./types";

export interface InitialQrQuery {
  tab: QrTab | null;
  text: string;
  title: string;
  fromQuery: boolean;
}

export function parseInitialQrQuery(searchParams: URLSearchParams): InitialQrQuery {
  const rawText = searchParams.get("text") ?? searchParams.get("url") ?? "";
  const text = rawText.trim().slice(0, 2000);
  const title = (searchParams.get("title") ?? "").trim().slice(0, 120);
  const rawTab = searchParams.get("tab");

  if (text.length > 0) {
    return {
      tab: "text",
      text,
      title,
      fromQuery: true,
    };
  }

  return {
    tab: rawTab === "text" || rawTab === "wifi" ? rawTab : null,
    text: "",
    title,
    fromQuery: false,
  };
}
