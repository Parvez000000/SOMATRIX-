/**
 * CORS (Part 11). The app is same-origin only: no route sends CORS headers
 * today, and src/proxy.ts strips any Access-Control-Allow-* header from
 * every response. If a route ever needs cross-origin access, it must use
 * this helper: exact origins from CORS_ALLOWED_ORIGINS only, never `*`,
 * and preflight (OPTIONS) answered explicitly by that route. Pure, so
 * unit tested.
 */

export interface CorsDecision {
  /** Headers to add; empty when the origin is not allowed. */
  headers: Record<string, string>;
  allowed: boolean;
}

export function corsHeadersFor(
  origin: string | null,
  allowList: readonly string[],
  opts: { methods: readonly string[]; credentials?: boolean; preflight?: boolean },
): CorsDecision {
  // "null", wildcards and anything not exactly on the list get nothing.
  if (!origin || origin === "null" || !allowList.includes(origin) || origin.includes("*")) {
    return { headers: { Vary: "Origin" }, allowed: false };
  }
  const headers: Record<string, string> = {
    // Always the exact origin, never "*", so credentials can never pair with a wildcard.
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
  };
  if (opts.credentials) headers["Access-Control-Allow-Credentials"] = "true";
  if (opts.preflight) {
    headers["Access-Control-Allow-Methods"] = opts.methods.join(", ");
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "600";
  }
  return { headers, allowed: true };
}
