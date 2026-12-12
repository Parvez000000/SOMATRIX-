import "server-only";

import { headers } from "next/headers";

import { env } from "@/lib/env";
import { CSRF_HEADER, isSameOriginRequest, isTrustedRouteRequest } from "@/lib/security/sameOrigin";
import { ForbiddenError } from "@/server/errors";

const APP_ORIGIN = new URL(env.APP_URL).origin;

/** Throws ForbiddenError unless the request comes from this site. */
export async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  if (
    !isSameOriginRequest(
      { origin: h.get("origin"), secFetchSite: h.get("sec-fetch-site") },
      APP_ORIGIN,
    )
  ) {
    throw new ForbiddenError();
  }
}

/**
 * For route handlers that change state or use cookies (Part 10): same
 * origin, Host matches APP_URL, and the custom CSRF header is present.
 * Cron routes use CRON_SECRET instead (src/lib/security/cronAuth.ts).
 */
export function assertTrustedRouteRequest(request: Request): boolean {
  return isTrustedRouteRequest(
    {
      origin: request.headers.get("origin"),
      secFetchSite: request.headers.get("sec-fetch-site"),
      host: request.headers.get("host"),
      forwardedHost: request.headers.get("x-forwarded-host"),
      csrfHeader: request.headers.get(CSRF_HEADER),
    },
    APP_ORIGIN,
  );
}
