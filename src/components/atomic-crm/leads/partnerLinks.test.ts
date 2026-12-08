import { describe, expect, it } from "vitest";

import { siteHookUrl } from "./partnerLinks";

describe("siteHookUrl", () => {
  it("builds the link of the public hook with the code and the secret", () => {
    expect(
      siteHookUrl(
        "https://api.example.ru/",
        "a1b2c3d4e5f60718293a4b5c",
        "s3cret",
      ),
    ).toBe(
      "https://api.example.ru/hook/lead?code=a1b2c3d4e5f60718293a4b5c&key=s3cret",
    );
  });

  it("escapes a secret that holds characters of a link", () => {
    expect(siteHookUrl("https://api.example.ru", "c", "a&b=c")).toContain(
      "key=a%26b%3Dc",
    );
  });
});
