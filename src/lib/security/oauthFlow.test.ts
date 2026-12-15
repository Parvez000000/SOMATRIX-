import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  checkIdTokenClaims,
  decodeJwtPayload,
  GOOGLE_ISSUERS,
  googleAuthorizeUrl,
  pkceChallenge,
  randomUrlToken,
  signPayload,
  verifyPayload,
} from "./oauthFlow";

const SECRET = "a-test-secret-that-is-long-enough-123456";
const NOW = new Date("2026-12-13T10:00:00Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe("PKCE and random values", () => {
  it("makes 256-bit base64url tokens", () => {
    const a = randomUrlToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomUrlToken()).not.toBe(a);
  });

  it("uses the RFC 7636 S256 challenge (appendix B example)", () => {
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
    expect(pkceChallenge("x")).toBe(createHash("sha256").update("x").digest("base64url"));
  });
});

describe("signed cookies", () => {
  const value = signPayload(SECRET, "google-flow", { state: "s1", next: "" }, later(60_000));

  it("round-trips before expiry", () => {
    expect(verifyPayload(SECRET, "google-flow", value, NOW)).toEqual({ state: "s1", next: "" });
  });

  it("refuses after expiry", () => {
    expect(verifyPayload(SECRET, "google-flow", value, later(60_001))).toBeNull();
  });

  it("refuses another purpose, another secret, or a changed body", () => {
    expect(verifyPayload(SECRET, "google-signup", value, NOW)).toBeNull();
    expect(verifyPayload(`${SECRET}x`, "google-flow", value, NOW)).toBeNull();
    const [body, mac] = value.split(".");
    const changed = Buffer.from(
      Buffer.from(body!, "base64url").toString().replace("s1", "s2"),
    ).toString("base64url");
    expect(verifyPayload(SECRET, "google-flow", `${changed}.${mac}`, NOW)).toBeNull();
  });

  it("refuses junk", () => {
    for (const v of [undefined, "", "a", "a.b.c", "x".repeat(5000), "e30.e30"]) {
      expect(verifyPayload(SECRET, "google-flow", v, NOW)).toBeNull();
    }
  });
});

describe("authorization URL", () => {
  it("asks only for openid, email and profile, with PKCE and a nonce", () => {
    const u = new URL(
      googleAuthorizeUrl({
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        clientId: "123-abc.apps.googleusercontent.com",
        redirectUri: "https://somatrix.example/login/google",
        state: "st",
        nonce: "no",
        codeChallenge: "ch",
      }),
    );
    expect(u.origin).toBe("https://accounts.google.com");
    expect(u.searchParams.get("scope")).toBe("openid email profile");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).toBe("ch");
    expect(u.searchParams.get("state")).toBe("st");
    expect(u.searchParams.get("nonce")).toBe("no");
    expect(u.searchParams.get("redirect_uri")).toBe("https://somatrix.example/login/google");
  });
});

describe("ID token claims", () => {
  const CLIENT = "123-abc.apps.googleusercontent.com";
  const nowSec = Math.floor(NOW.getTime() / 1000);
  const good = {
    iss: "https://accounts.google.com",
    aud: CLIENT,
    azp: CLIENT,
    exp: nowSec + 3600,
    iat: nowSec,
    nonce: "n-123",
    sub: "10769150350006150715113082367",
    email: "Asha.Verma@Example.com",
    email_verified: true,
    name: "Asha Verma",
  };
  const check = (claims: Record<string, unknown> | null) =>
    checkIdTokenClaims(claims, {
      clientId: CLIENT,
      nonce: "n-123",
      issuers: GOOGLE_ISSUERS,
      now: NOW,
    });

  it("accepts good claims and lowercases the email", () => {
    expect(check(good)).toEqual({
      subject: good.sub,
      email: "asha.verma@example.com",
      emailVerified: true,
      name: "Asha Verma",
    });
  });

  it("reports an unverified email", () => {
    expect(check({ ...good, email_verified: false })?.emailVerified).toBe(false);
    expect(check({ ...good, email_verified: undefined })?.emailVerified).toBe(false);
  });

  it.each([
    ["issuer", { iss: "https://evil.example" }],
    ["audience", { aud: "other.apps.googleusercontent.com" }],
    ["audience list", { aud: [CLIENT, "other"] }],
    ["authorized party", { azp: "other" }],
    ["expired", { exp: nowSec - 120 }],
    ["issued in the future", { iat: nowSec + 3600 }],
    ["nonce", { nonce: "n-999" }],
    ["missing nonce", { nonce: undefined }],
    ["subject", { sub: "" }],
    ["email", { email: "not-an-email" }],
  ])("refuses a bad %s", (_label, change) => {
    expect(check({ ...good, ...change })).toBeNull();
  });

  it("decodes only well-formed JWTs", () => {
    const payload = Buffer.from(JSON.stringify(good)).toString("base64url");
    expect(decodeJwtPayload(`h.${payload}.s`)).toEqual(good);
    for (const v of [
      null,
      1,
      "a.b",
      "a..c",
      "a.!!!.c",
      `h.${Buffer.from("[1]").toString("base64url")}.s`,
    ]) {
      expect(decodeJwtPayload(v)).toBeNull();
    }
    expect(check(null)).toBeNull();
  });
});
