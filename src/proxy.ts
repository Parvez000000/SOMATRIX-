/**
 * Next.js Proxy (the file convention formerly called middleware.ts; renamed
 * in Next.js 16). Runs before every page and API route. In order:
 *   1. a fresh request id (never a client-sent one);
 *   2. HTTP method allowlist (405) and request body size limit (413);
 *   3. the general API rate limit (429 with Retry-After), Part 11;
 *   4. server action calls (the Next-Action header): the caller's session
 *      must fit the action's entry in src/server/http/actionAccess.ts, else
 *      401 (no session) or 404 (wrong role, or an unknown action);
 *   5. the COARSE role gate:
 *        /admin          -> ADMIN (404 for everyone else)
 *        /ops            -> ADMIN, REPRESENTATIVE (404 for everyone else)
 *        /practitioner   -> PRACTITIONER
 *        /account        -> CUSTOMER
 *      Every page, server action and route handler enforces the policy
 *      again (src/server/auth/session.ts, src/server/authz/can.ts);
 *   6. security headers on the response, with a per-request CSP nonce that
 *      Next.js applies to its own scripts (docs/SECURITY_HEADERS.md).
 */
import "server-only";

import { randomUUID } from "node:crypto";

import { type NextRequest, NextResponse } from "next/server";

import { env } from "@/lib/env";
import { clientIpFrom } from "@/lib/security/clientIp";
import { hashIp } from "@/lib/security/ipHash";
import { applySecurityHeaders, buildCsp, newNonce } from "@/lib/security/securityHeaders";
import { SESSION_COOKIE_NAME } from "@/lib/security/sessionCookie";
import { gateDecision, gateRuleFor, REQUEST_ID_HEADER } from "@/server/auth/gate";
import { actionDecision, isActionId } from "@/server/http/actionAccess";
import { actionNameFor } from "@/server/http/actionManifest";
import { methodDecision } from "@/server/http/requestRules";
import { resolveSession } from "@/server/repositories/sessions";
import { rateLimit } from "@/server/security/rateLimit";

/** CSP for API responses: they are data, never documents that run anything. */
const API_CSP =
  "default-src 'none'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; sandbox";

const DEV = env.NODE_ENV === "development";
const HTTPS = env.APP_URL.startsWith("https://");

function plain(status: number, body: string, isApi: boolean, extra: Record<string, string> = {}) {
  const headers = new Headers({ "Cache-Control": "no-store", ...extra });
  if (isApi) {
    headers.set("Content-Type", "application/json; charset=utf-8");
    return new NextResponse(JSON.stringify({ error: body }), { status, headers });
  }
  headers.set("Content-Type", "text/plain; charset=utf-8");
  return new NextResponse(body, { status, headers });
}

export async function proxy(request: NextRequest) {
  const requestId = randomUUID();
  const { pathname } = request.nextUrl;
  const isApi = pathname === "/api" || pathname.startsWith("/api/");
  const nonce = newNonce();
  const csp = isApi ? API_CSP : buildCsp({ nonce, dev: DEV, https: HTTPS });

  const forwarded = new Headers(request.headers);
  forwarded.set(REQUEST_ID_HEADER, requestId);
  // Next.js reads the nonce from the request's CSP header and adds it to its scripts.
  forwarded.set("Content-Security-Policy", csp);
  forwarded.set("x-nonce", nonce);

  let response: NextResponse;
  const methodCheck = methodDecision({
    pathname,
    method: request.method,
    contentType: request.headers.get("content-type"),
    contentLength: request.headers.get("content-length"),
    isServerAction: request.headers.has("next-action"),
  });

  if (methodCheck.kind === "methodNotAllowed") {
    response = plain(405, isApi ? "method_not_allowed" : "Method not allowed", isApi, {
      Allow: methodCheck.allow.join(", "),
    });
  } else if (methodCheck.kind === "tooLarge") {
    response = plain(413, isApi ? "too_large" : "Request too large", isApi);
  } else {
    response = await route(request, pathname, isApi, forwarded);
  }

  applySecurityHeaders(response.headers, pathname, csp);
  // Pages carry a per-request nonce and many show personal data: never cached
  // by browsers or shared caches. API responses are never cached either.
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

async function route(
  request: NextRequest,
  pathname: string,
  isApi: boolean,
  forwarded: Headers,
): Promise<NextResponse> {
  if (isApi) {
    const ip = clientIpFrom(request.headers, {
      header: env.TRUSTED_IP_HEADER,
      hops: env.TRUSTED_PROXY_HOPS,
    });
    const limit = await rateLimit("api", hashIp(ip, env.SESSION_SECRET) ?? "unknown");
    if (!limit.allowed) {
      return plain(429, "rate_limited", true, { "Retry-After": String(limit.retryAfterSeconds) });
    }
  }

  const rule = gateRuleFor(pathname);
  const actionId = request.method === "POST" ? request.headers.get("next-action") : null;
  if (!rule && actionId === null) return NextResponse.next({ request: { headers: forwarded } });

  const session = await resolveSession(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  if (actionId !== null) {
    const name = isActionId(actionId) ? actionNameFor(actionId) : null;
    const verdict = actionDecision(name, session);
    if (verdict === "unauthenticated") return plain(401, "Sign in required", false);
    if (verdict === "notFound") return plain(404, "Not found", false);
  }
  if (!rule) return NextResponse.next({ request: { headers: forwarded } });

  const decision = gateDecision(pathname, session);
  let response: NextResponse;
  if (decision.kind === "notFound") {
    response = plain(404, "Not found", false);
  } else if (decision.kind === "redirect" && !wantsPage(request)) {
    // Downloads and API-style calls get a plain 401; only page loads are sent to sign in.
    response = plain(401, "Sign in required", false);
  } else if (decision.kind === "redirect") {
    response = NextResponse.redirect(new URL(decision.to, request.url), 303);
  } else {
    response = NextResponse.next({ request: { headers: forwarded } });
  }
  if (rule.hidden) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/** A browser page load or a Next.js router request (which follows redirects itself). */
function wantsPage(request: NextRequest): boolean {
  if (request.headers.has("rsc") || request.headers.has("next-router-prefetch")) return true;
  return (request.headers.get("accept") ?? "").includes("text/html");
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
