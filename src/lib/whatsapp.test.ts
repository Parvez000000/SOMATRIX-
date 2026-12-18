import { describe, expect, it } from "vitest";

import { WHATSAPP_GREETING, whatsappLink } from "./whatsapp";

describe("whatsappLink", () => {
  it("builds a wa.me link with the greeting already typed", () => {
    expect(whatsappLink("+91 98100 00000")).toBe(
      `https://wa.me/919810000000?text=${encodeURIComponent(WHATSAPP_GREETING)}`,
    );
  });

  it("accepts the number with or without +91, spaces or hyphens", () => {
    for (const n of ["9810000000", "919810000000", "+919810000000", "98100-00000"]) {
      expect(whatsappLink(n, "Hi")).toBe("https://wa.me/919810000000?text=Hi");
    }
  });

  it("encodes the message", () => {
    expect(whatsappLink("9810000000", "a b&c?")).toBe(
      "https://wa.me/919810000000?text=a%20b%26c%3F",
    );
  });

  it("returns undefined when the number is missing or invalid", () => {
    expect(whatsappLink(undefined)).toBeUndefined();
    expect(whatsappLink("")).toBeUndefined();
    expect(whatsappLink("12345")).toBeUndefined();
    expect(whatsappLink("5810000000")).toBeUndefined();
    expect(whatsappLink("https://evil.example/9810000000")).toBeUndefined();
  });
});
