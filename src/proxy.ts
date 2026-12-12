/**
 * Next.js Proxy (the file convention formerly called middleware.ts; renamed
 * in Next.js 16). A COARSE first gate only:
 *   /admin and /ops   -> ADMIN, REPRESENTATIVE (404 for everyone else)
 *   /practitioner     -> PRACTITIONER
 *   /account          -> CUSTOMER
 * Every page, server action and route handler enforces the policy again
 * (src/server/auth/session.ts, src/server/authz/can.ts). It also stamps each
 * request with a fresh request id and marks staff areas noindex.
 */
import { randomUUID } from "node:crypto";

import { type NextRequest, NextResponse } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/security/sessionCookie";
import { gateDecision, gateRuleFor, REQUEST_ID_HEADER } from "@/server/auth/gate";
import { resolveSession } from "@/server/repositories/sessions";

const NO_STORE_PREFIXES = ["/track", "/book"] as const;

export async function proxy(request: NextRequest) {
  const requestId = randomUUID();
  const forwarded = new Headers(request.headers);
  // Never trust a client-sent request id.
  forwarded.set(REQUEST_ID_HEADER, requestId);

  const { pathname } = request.nextUrl;
  const rule = gateRuleFor(pathname);
  let response: NextResponse;

  if (!rule) {
    response = NextResponse.next({ request: { headers: forwarded } });
  } else {
    const session = await resolveSession(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    const decision = gateDecision(pathname, session);
    if (decision.kind === "notFound") {
      response = new NextResponse("Not found", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    } else if (decision.kind === "redirect") {
      response = NextResponse.redirect(new URL(decision.to, request.url), 303);
    } else {
      response = NextResponse.next({ request: { headers: forwarded } });
    }
    response.headers.set("Cache-Control", "no-store");
    if (rule.hidden) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  // Part 9: tracking, receipts and the (possibly prefilled) booking form are never cached.
  if (NO_STORE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    response.headers.set("Cache-Control", "no-store");
  }
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
