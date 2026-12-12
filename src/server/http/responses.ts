/** Shared route handler responses (Part 11). Generic, no-store, with the request id. */
import "server-only";

import type { RequestContext } from "@/server/requestContext";
import { RateLimitedError } from "@/server/security/rateLimit";

function headers(ctx: RequestContext, extra: Record<string, string> = {}): HeadersInit {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...(ctx.requestId ? { "x-request-id": ctx.requestId } : {}),
    ...extra,
  };
}

/** 429 with Retry-After. Says nothing about whether the thing asked for exists. */
export function rateLimitedResponse(err: RateLimitedError, ctx: RequestContext): Response {
  return new Response(JSON.stringify({ error: "rate_limited", message: err.message }), {
    status: 429,
    headers: headers(ctx, { "Retry-After": String(err.retryAfterSeconds) }),
  });
}

/** 500 with only a request id: no message, no stack trace. */
export function serverErrorResponse(ctx: RequestContext): Response {
  return new Response(JSON.stringify({ error: "server", requestId: ctx.requestId }), {
    status: 500,
    headers: headers(ctx),
  });
}

export { RateLimitedError };
