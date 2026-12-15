/**
 * Pure building blocks for Sign in with Google (docs/AUTH.md): PKCE, signed
 * short-lived cookies, the authorization URL and the ID token claim checks.
 * No environment or network access, so everything here is unit tested.
 *
 * The OAuth "state" value and the PKCE verifier live in a signed, HttpOnly
 * cookie bound to the browser that started the sign-in, which is what stops
 * login CSRF (someone tricking a browser into signing in to their account).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** A random 256-bit value in base64url (43 characters). */
export function randomUrlToken(): string {
  return randomBytes(32).toString("base64url");
}

/** RFC 7636 S256 code challenge for a verifier. */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

/** Constant-time string comparison (false for different lengths). */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

// ------------------------------------------------------------------ signed cookies

/** What a signed cookie is for, so one kind can never be replayed as another. */
export type SignedPurpose = "google-flow" | "google-signup";

function signingKey(secret: string, purpose: SignedPurpose): Buffer {
  return createHmac("sha256", secret).update(`somatrix-oauth-cookie:${purpose}`).digest();
}

/** `base64url(json).base64url(hmac)`, with the expiry inside the signed part. */
export function signPayload(
  secret: string,
  purpose: SignedPurpose,
  payload: Record<string, string>,
  expiresAt: Date,
): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, p: purpose, e: expiresAt.getTime() }),
    "utf8",
  ).toString("base64url");
  const mac = createHmac("sha256", signingKey(secret, purpose)).update(body).digest("base64url");
  return `${body}.${mac}`;
}

/** The payload when the signature, purpose and expiry are all good; otherwise null. */
export function verifyPayload(
  secret: string,
  purpose: SignedPurpose,
  value: string | undefined,
  now: Date,
): Record<string, string> | null {
  if (typeof value !== "string" || value.length > 4000) return null;
  const [body, mac, extra] = value.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const expected = createHmac("sha256", signingKey(secret, purpose))
    .update(body)
    .digest("base64url");
  if (!safeEqual(mac, expected)) return null;
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const rec = data as Record<string, unknown>;
  if (rec.p !== purpose || typeof rec.e !== "number" || rec.e <= now.getTime()) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k === "p" || k === "e") continue;
    if (typeof v !== "string") return null;
    out[k] = v;
  }
  return out;
}

// ------------------------------------------------------------------ Google endpoints

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;

/** Only what is needed: who the person is and their email address. */
const GOOGLE_SCOPES = "openid email profile";

export function googleAuthorizeUrl(opts: {
  authorizeUrl: string;
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const u = new URL(opts.authorizeUrl);
  u.searchParams.set("client_id", opts.clientId);
  u.searchParams.set("redirect_uri", opts.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", GOOGLE_SCOPES);
  u.searchParams.set("state", opts.state);
  u.searchParams.set("nonce", opts.nonce);
  u.searchParams.set("code_challenge", opts.codeChallenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("prompt", "select_account");
  return u.toString();
}

// ------------------------------------------------------------------ ID token

export interface GoogleIdentity {
  /** Google's stable account id. */
  subject: string;
  /** Lowercased. */
  email: string;
  emailVerified: boolean;
  /** As given by Google; the finish-sign-up form validates it before it is stored. */
  name: string;
}

/** Decodes a JWT's payload without checking its signature (see checkIdTokenClaims). */
export function decodeJwtPayload(jwt: unknown): Record<string, unknown> | null {
  if (typeof jwt !== "string" || jwt.length > 8000) return null;
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const data: unknown = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof data === "object" && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * OpenID Connect Core 3.1.3.7. The ID token comes straight from Google's
 * token endpoint over TLS in exchange for our client secret, so (item 6 of
 * that section) TLS server validation stands in for the signature check.
 * Every claim is still checked: issuer, audience, authorized party, expiry,
 * issue time and the nonce from this browser's sign-in.
 */
export function checkIdTokenClaims(
  claims: Record<string, unknown> | null,
  expected: { clientId: string; nonce: string; issuers: readonly string[]; now: Date },
): GoogleIdentity | null {
  if (!claims) return null;
  const nowSec = Math.floor(expected.now.getTime() / 1000);
  const { iss, aud, azp, exp, iat, nonce, sub, email, email_verified: verified, name } = claims;
  if (typeof iss !== "string" || !expected.issuers.includes(iss)) return null;
  const audOk = Array.isArray(aud)
    ? aud.length === 1 && aud[0] === expected.clientId
    : aud === expected.clientId;
  if (!audOk) return null;
  if (azp !== undefined && azp !== expected.clientId) return null;
  if (typeof exp !== "number" || exp <= nowSec - 60) return null;
  if (typeof iat !== "number" || iat > nowSec + 300) return null;
  if (typeof nonce !== "string" || !safeEqual(nonce, expected.nonce)) return null;
  if (typeof sub !== "string" || !/^[A-Za-z0-9_-]{1,255}$/.test(sub)) return null;
  if (typeof email !== "string" || email.length > 254 || !email.includes("@")) return null;
  return {
    subject: sub,
    email: email.trim().toLowerCase(),
    // Google sends a boolean; very old tokens sent the string "true".
    emailVerified: verified === true || verified === "true",
    name: typeof name === "string" ? name.trim().slice(0, 200) : "",
  };
}
