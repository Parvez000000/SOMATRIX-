import "server-only";

import { headers } from "next/headers";

import { env } from "@/lib/env";
import { isSameOriginRequest } from "@/lib/security/sameOrigin";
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

/** For route handlers that receive the Request directly. */
export function isSameOrigin(request: Request): boolean {
  return isSameOriginRequest(
    { origin: request.headers.get("origin"), secFetchSite: request.headers.get("sec-fetch-site") },
    APP_ORIGIN,
  );
}
