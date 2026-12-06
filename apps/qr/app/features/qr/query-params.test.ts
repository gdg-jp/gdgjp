import { describe, expect, it } from "vitest";
import { parseInitialQrQuery } from "./query-params";

describe("parseInitialQrQuery", () => {
  it("switches to text tab when text or url query parameter is present", () => {
    const parsed = parseInitialQrQuery(
      new URLSearchParams("text=https%3A%2F%2Fgdgs.jp%2Fdevfest&title=DevFest"),
    );
    expect(parsed).toEqual({
      tab: "text",
      text: "https://gdgs.jp/devfest",
      title: "DevFest",
      fromQuery: true,
    });
  });

  it("supports url alias parameter", () => {
    const parsed = parseInitialQrQuery(new URLSearchParams("url=https://gdgs.jp/hello"));
    expect(parsed.tab).toBe("text");
    expect(parsed.text).toBe("https://gdgs.jp/hello");
    expect(parsed.fromQuery).toBe(true);
  });

  it("preserves explicit tab selection without text", () => {
    expect(parseInitialQrQuery(new URLSearchParams("tab=text"))).toEqual({
      tab: "text",
      text: "",
      title: "",
      fromQuery: false,
    });
    expect(parseInitialQrQuery(new URLSearchParams(""))).toEqual({
      tab: null,
      text: "",
      title: "",
      fromQuery: false,
    });
  });
});
