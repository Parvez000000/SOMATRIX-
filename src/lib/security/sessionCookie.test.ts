import { describe, expect, it } from "vitest";

import {
  clearedSessionCookieOptions,
  looksLikeSessionToken,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "./sessionCookie";
import { generateToken } from "./tokens";

describe("session cookie", () => {
  it("uses the __Host- prefix", () => {
    expect(SESSION_COOKIE_NAME.startsWith("__Host-")).toBe(true);
  });

  it("is HttpOnly, Secure, SameSite=Lax, Path=/ and has no Domain", () => {
    const expires = new Date("2026-12-11T00:00:00Z");
    const opts = sessionCookieOptions(expires);
    expect(opts).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/", expires });
    expect("domain" in opts).toBe(false);
    const cleared = clearedSessionCookieOptions();
    expect(cleared).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  });

  it("recognises only well-formed 256-bit tokens", () => {
    expect(looksLikeSessionToken(generateToken())).toBe(true);
    expect(looksLikeSessionToken("short")).toBe(false);
    expect(looksLikeSessionToken(undefined)).toBe(false);
    expect(looksLikeSessionToken(`${generateToken()}x`)).toBe(false);
  });
});
