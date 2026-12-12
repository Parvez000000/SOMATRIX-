import { describe, expect, it } from "vitest";

import { ATTACK_STRINGS } from "../../../tests/attackCorpus";

import { isSafeInternalPath, safeHref, safeImageSrc, telHref } from "./safeUrl";

describe("isSafeInternalPath", () => {
  it.each([
    "/",
    "/account",
    "/ops/requests/0b9d3f0e-2c1a-4d1e-9f00-0a1b2c3d4e5f",
    "/admin/coverage?q=110&page=2",
  ])("accepts %s", (p) => expect(isSafeInternalPath(p)).toBe(true));

  it.each([
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "/%2F%2Fevil.example",
    "/../etc/passwd",
    "/a/./b",
    "account",
    "/a b",
    "/a\u0000b",
    "/" + "a".repeat(300),
    "",
  ])("rejects %j", (p) => expect(isSafeInternalPath(p)).toBe(false));
});

describe("safeHref", () => {
  it("keeps internal paths, fragments, https, tel and mailto", () => {
    for (const ok of [
      "/track",
      "#book-name",
      "https://www.google.com/maps/search/?api=1&query=x",
      "tel:+919876543210",
      "mailto:help@example.com",
    ]) {
      expect(safeHref(ok)).toBe(ok);
    }
  });

  it.each([
    "javascript:alert(1)",
    " javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "http://example.com",
    "//example.com",
    `https://${["user", "pw"].join(":")}@example.com`,
    "mailto:a@b.com?bcc=c@d.com",
  ])("turns %j into #", (bad) => expect(safeHref(bad)).toBe("#"));

  it.each(ATTACK_STRINGS)("never passes a script URL through for %j", (attack) => {
    const out = safeHref(attack);
    expect(out === "#" || out.startsWith("/") || out.startsWith("https://")).toBe(true);
    expect(out).not.toMatch(/^\s*(javascript|data|vbscript):/i);
  });
});

describe("safeImageSrc and telHref", () => {
  it("images: internal or https only", () => {
    expect(safeImageSrc("/photos/home.jpg")).toBe("/photos/home.jpg");
    expect(safeImageSrc("https://cdn.example.com/a.jpg")).toBe("https://cdn.example.com/a.jpg");
    expect(safeImageSrc("data:image/svg+xml,<svg onload=alert(1)>")).toBeNull();
    expect(safeImageSrc("javascript:alert(1)")).toBeNull();
    expect(safeImageSrc("//cdn.example.com/a.jpg")).toBeNull();
  });

  it("tel links keep digits and one leading + only", () => {
    expect(telHref("+919876543210")).toBe("tel:+919876543210");
    expect(telHref('+91 98765\u0000 43210"><script>')).toBe("tel:+919876543210");
    expect(telHref("javascript:alert(1)")).toBe("#");
  });
});
