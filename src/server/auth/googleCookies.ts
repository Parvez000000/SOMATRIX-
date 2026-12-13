/**
 * The two short-lived cookies of Sign in with Google (docs/AUTH.md):
 *
 *  - the flow cookie holds this browser's OAuth state, PKCE verifier, nonce
 *    and where to go afterwards, for 10 minutes;
 *  - the sign-up cookie holds a Google identity that has no SOMATRIX account
 *    yet, for 15 minutes, while the person finishes the short sign-up form.
 *
 * Both are HttpOnly, Secure, `__Host-` and HMAC-signed with a key derived
 * from SESSION_SECRET, so the browser cannot change them. SameSite=Lax,
 * because Google sends the person back with a top-level GET.
 */
import "server-only";

import { cookies } from "next/headers";

import { env } from "@/lib/env";
import type { GoogleIdentity } from "@/lib/security/oauthFlow";
import { signPayload, verifyPayload } from "@/lib/security/oauthFlow";

const FLOW_COOKIE = "__Host-somatrix_google";
const SIGNUP_COOKIE = "__Host-somatrix_google_signup";
const FLOW_TTL_MS = 10 * 60 * 1000;
const SIGNUP_TTL_MS = 15 * 60 * 1000;

const base = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export interface GoogleFlow {
  state: string;
  verifier: string;
  nonce: string;
  /** Where to go after signing in ("" for the account home). Re-checked on use. */
  next: string;
}

export async function setFlowCookie(flow: GoogleFlow, now: Date = new Date()): Promise<void> {
  const expires = new Date(now.getTime() + FLOW_TTL_MS);
  const value = signPayload(env.SESSION_SECRET, "google-flow", { ...flow }, expires);
  (await cookies()).set(FLOW_COOKIE, value, { ...base, expires });
}

/** Reads and clears the flow cookie: each sign-in attempt can be finished once. */
export async function takeFlowCookie(now: Date = new Date()): Promise<GoogleFlow | null> {
  const jar = await cookies();
  const raw = jar.get(FLOW_COOKIE)?.value;
  if (raw !== undefined) jar.set(FLOW_COOKIE, "", { ...base, maxAge: 0 });
  const p = verifyPayload(env.SESSION_SECRET, "google-flow", raw, now);
  if (!p?.state || !p.verifier || !p.nonce || p.next === undefined) return null;
  return { state: p.state, verifier: p.verifier, nonce: p.nonce, next: p.next };
}

export async function setSignupCookie(
  identity: GoogleIdentity,
  now: Date = new Date(),
): Promise<void> {
  const expires = new Date(now.getTime() + SIGNUP_TTL_MS);
  const value = signPayload(
    env.SESSION_SECRET,
    "google-signup",
    { sub: identity.subject, email: identity.email, name: identity.name },
    expires,
  );
  (await cookies()).set(SIGNUP_COOKIE, value, { ...base, expires });
}

/** A verified Google identity waiting to finish sign-up, or null. */
export async function readSignupCookie(
  now: Date = new Date(),
): Promise<{ subject: string; email: string; name: string } | null> {
  const raw = (await cookies()).get(SIGNUP_COOKIE)?.value;
  const p = verifyPayload(env.SESSION_SECRET, "google-signup", raw, now);
  if (!p?.sub || !p.email || p.name === undefined) return null;
  return { subject: p.sub, email: p.email, name: p.name };
}

export async function clearSignupCookie(): Promise<void> {
  (await cookies()).set(SIGNUP_COOKIE, "", { ...base, maxAge: 0 });
}
