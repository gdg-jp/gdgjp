import { describe, expect, it } from "vitest";
import { downloadFilename, originalUrl } from "./download";

describe("downloadFilename", () => {
  it("keeps an uploaded filename that already has an extension", () => {
    expect(downloadFilename({ id: "abcd1234", filename: "poster.final.PNG" }, "image/png")).toBe(
      "poster.final.PNG",
    );
  });

  it("adds the extension implied by the content type", () => {
    expect(downloadFilename({ id: "abcd1234", filename: "poster" }, "image/jpeg")).toBe(
      "poster.jpg",
    );
    expect(downloadFilename({ id: "abcd1234", filename: null }, "image/webp; q=1")).toBe(
      "abcd1234.webp",
    );
  });

  it("falls back to the id without guessing an unknown type", () => {
    expect(downloadFilename({ id: "abcd1234", filename: "  " }, "application/octet-stream")).toBe(
      "abcd1234",
    );
    expect(downloadFilename({ id: "abcd1234", filename: null }, null)).toBe("abcd1234");
  });
});

describe("originalUrl", () => {
  it("requests the uploaded bytes", () => {
    expect(originalUrl("abcd1234")).toBe("/abcd1234?f=original");
  });
});
