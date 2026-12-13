/**
 * Google sign-in adapter (OpenID Connect, authorization code flow with PKCE).
 * CLAUDE.md: external services go through src/lib/providers.
 *
 * Only for CUSTOMER accounts (docs/AUTH.md). Turned on by setting both
 * GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; otherwise the button is hidden
 * and the routes answer 404. The code, tokens and secret are never logged.
 */
import "server-only";

import { env } from "@/lib/env";
import {
  checkIdTokenClaims,
  decodeJwtPayload,
  GOOGLE_AUTHORIZE_URL,
  GOOGLE_ISSUERS,
  GOOGLE_TOKEN_URL,
  type GoogleIdentity,
  googleAuthorizeUrl,
} from "@/lib/security/oauthFlow";

/**
 * Where Google sends the person back. Register exactly this path (on every
 * APP_URL) as an "Authorized redirect URI" in Google Cloud Console.
 */
const GOOGLE_CALLBACK_PATH = "/login/google";

export function googleSignInEnabled(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

function endpoints(): { authorize: string; token: string; issuers: readonly string[] } {
  // The env schema allows the test stand-in only in development.
  const test = env.GOOGLE_OAUTH_TEST_URL;
  if (test) return { authorize: `${test}/authorize`, token: `${test}/token`, issuers: [test] };
  return { authorize: GOOGLE_AUTHORIZE_URL, token: GOOGLE_TOKEN_URL, issuers: GOOGLE_ISSUERS };
}

function redirectUri(): string {
  return new URL(GOOGLE_CALLBACK_PATH, env.APP_URL).toString();
}

export function buildGoogleAuthorizeUrl(flow: {
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  if (!env.GOOGLE_CLIENT_ID) throw new Error("Google sign-in is not configured");
  return googleAuthorizeUrl({
    authorizeUrl: endpoints().authorize,
    clientId: env.GOOGLE_CLIENT_ID,
    redirectUri: redirectUri(),
    ...flow,
  });
}

/**
 * Exchanges the one-time code for Google's ID token and checks its claims.
 * Null for anything unexpected (network error, refusal, a bad claim).
 */
export async function exchangeGoogleCode(
  code: string,
  codeVerifier: string,
  nonce: string,
  now: Date = new Date(),
): Promise<GoogleIdentity | null> {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  const ep = endpoints();
  try {
    const res = await fetch(ep.token, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        code_verifier: codeVerifier,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri(),
      }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const idToken =
      typeof body === "object" && body !== null ? (body as { id_token?: unknown }).id_token : null;
    return checkIdTokenClaims(decodeJwtPayload(idToken), {
      clientId,
      nonce,
      issuers: ep.issuers,
      now,
    });
  } catch {
    return null;
  }
}
