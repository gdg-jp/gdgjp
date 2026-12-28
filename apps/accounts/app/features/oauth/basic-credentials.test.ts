import { describe, expect, it } from "vitest";
import { parseBasicCredentials } from "./basic-credentials";

const basic = (credentials: string) => `Basic ${btoa(credentials)}`;

describe("parseBasicCredentials", () => {
  it("decodes the form-urlencoded client ID and secret", () => {
    expect(parseBasicCredentials(basic("app%3Aone:s+cret%2B:x"))).toEqual({
      clientId: "app:one",
      clientSecret: "s cret+:x",
    });
  });

  it("ignores whitespace around the encoded credentials", () => {
    expect(parseBasicCredentials(`Basic  ${btoa("app:secret")} `)).toEqual({
      clientId: "app",
      clientSecret: "secret",
    });
  });

  it("refuses a header that does not carry a client ID and a decodable secret", () => {
    for (const header of [
      null,
      "Bearer token",
      "Basic !!!",
      basic("no-separator"),
      basic(":secret"),
      basic("app:%"),
      basic("%:secret"),
    ]) {
      expect(parseBasicCredentials(header), String(header)).toBeNull();
    }
  });
});
