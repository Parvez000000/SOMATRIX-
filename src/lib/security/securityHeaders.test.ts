import { describe, expect, it } from "vitest";

import { applySecurityHeaders, buildCsp, HSTS, newNonce } from "./securityHeaders";

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp.split(";").map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name!, values];
    }),
  );
}

describe("buildCsp", () => {
  const prod = directives(buildCsp({ nonce: "abc123", dev: false, https: true }));

  it("is strict in production: nonce, self and Turnstile only", () => {
    expect(prod.get("default-src")).toEqual(["'self'"]);
    const scripts = prod.get("script-src")!;
    expect(scripts).toContain("'self'");
    expect(scripts).toContain("'nonce-abc123'");
    expect(scripts).toContain("https://challenges.cloudflare.com");
    expect(scripts.join(" ")).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
    expect(prod.get("style-src")).toEqual(["'self'"]);
    expect(prod.get("frame-src")).toEqual(["https://challenges.cloudflare.com"]);
    expect(prod.get("img-src")).toEqual(["'self'", "data:"]);
    expect(prod.get("font-src")).toEqual(["'self'"]);
    expect(prod.get("connect-src")).toEqual(["'self'"]);
    expect(prod.get("object-src")).toEqual(["'none'"]);
    expect(prod.get("base-uri")).toEqual(["'self'"]);
    // Google's sign-in page, for "Continue with Google" without JavaScript.
    expect(prod.get("form-action")).toEqual(["'self'", "https://accounts.google.com"]);
    expect(prod.get("frame-ancestors")).toEqual(["'none'"]);
    expect(prod.has("upgrade-insecure-requests")).toBe(true);
  });

  it("relaxes only what next dev needs", () => {
    const dev = directives(buildCsp({ nonce: "n", dev: true, https: true }));
    expect(dev.get("script-src")).toContain("'unsafe-eval'");
    expect(dev.get("script-src")).not.toContain("'unsafe-inline'");
    expect(dev.has("upgrade-insecure-requests")).toBe(false);
  });

  it("adds upgrade-insecure-requests only for an https site", () => {
    expect(buildCsp({ nonce: "n", dev: false, https: false })).not.toContain(
      "upgrade-insecure-requests",
    );
  });

  it("makes a fresh 128-bit nonce each time", () => {
    const a = newNonce();
    expect(Buffer.from(a, "base64")).toHaveLength(16);
    expect(newNonce()).not.toBe(a);
  });
});

describe("applySecurityHeaders", () => {
  it("sets every header and strips CORS and X-Powered-By", () => {
    const h = new Headers({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Credentials": "true",
      "X-Powered-By": "Next.js",
    });
    applySecurityHeaders(h, "/", "default-src 'self'");
    expect(h.get("Strict-Transport-Security")).toBe(HSTS);
    expect(HSTS).not.toContain("preload");
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    expect(h.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(h.get("Permissions-Policy")).toMatch(
      /camera=\(\).*microphone=\(\).*geolocation=\(\).*payment=\(\).*usb=\(\)/,
    );
    expect(h.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(h.get("X-Frame-Options")).toBe("DENY");
    expect(h.get("Content-Security-Policy")).toBe("default-src 'self'");
    expect(h.get("Access-Control-Allow-Origin")).toBeNull();
    expect(h.get("Access-Control-Allow-Credentials")).toBeNull();
    expect(h.get("X-Powered-By")).toBeNull();
  });

  it("keeps tokens in emailed links out of the Referer", () => {
    const h = new Headers();
    applySecurityHeaders(h, "/reset-password", null);
    expect(h.get("Referrer-Policy")).toBe("no-referrer");
  });
});
