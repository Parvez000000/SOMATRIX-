/**
 * Session cookie settings (CLAUDE.md Part 3). `__Host-` requires Secure,
 * Path=/ and no Domain, so the cookie cannot be set or overwritten by a
 * subdomain. Pure, so the flags are unit tested.
 */
export const SESSION_COOKIE_NAME = "__Host-somatrix_session";

export interface SessionCookieOptions {
  httpOnly: true;
  secure: true;
  sameSite: "lax";
  path: "/";
  expires?: Date;
  maxAge?: number;
}

/**
 * Options for setting the cookie. The cookie expires with the session's
 * absolute timeout; the idle timeout is enforced server-side.
 */
export function sessionCookieOptions(expiresAt: Date): SessionCookieOptions {
  return { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: expiresAt };
}

/** Options for clearing the cookie (same attributes, expired). */
export function clearedSessionCookieOptions(): SessionCookieOptions {
  return { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 };
}

/** A session token is 32 random bytes in base64url: 43 characters. */
export function looksLikeSessionToken(value: string | undefined): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}
