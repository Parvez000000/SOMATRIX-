import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { APP_ENV: "development", APP_URL: "http://localhost:3000" } }));

const { acceptSiteverify } = await import("./botCheck");

describe("acceptSiteverify", () => {
  const strict = { hostname: "somatrix.example", action: "booking" as const, strict: true };

  it("needs success, this hostname and the form's action", () => {
    expect(
      acceptSiteverify({ success: true, hostname: "somatrix.example", action: "booking" }, strict),
    ).toBe(true);
    expect(
      acceptSiteverify({ success: false, hostname: "somatrix.example", action: "booking" }, strict),
    ).toBe(false);
    expect(
      acceptSiteverify(
        { success: "true", hostname: "somatrix.example", action: "booking" },
        strict,
      ),
    ).toBe(false);
    expect(
      acceptSiteverify({ success: true, hostname: "evil.example", action: "booking" }, strict),
    ).toBe(false);
    expect(
      acceptSiteverify({ success: true, hostname: "somatrix.example", action: "contact" }, strict),
    ).toBe(false);
    expect(acceptSiteverify(null, strict)).toBe(false);
  });

  it("in development accepts Cloudflare's test keys (any hostname)", () => {
    expect(
      acceptSiteverify({ success: true, hostname: "example.com" }, { ...strict, strict: false }),
    ).toBe(true);
    expect(acceptSiteverify({ success: false }, { ...strict, strict: false })).toBe(false);
  });
});
