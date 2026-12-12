/**
 * CSRF check for state-changing requests (CLAUDE.md security rule 11).
 * Server actions also get Next.js's own Origin/Host check, and the session
 * cookie is SameSite=Lax; this is a further, explicit check that every server
 * action and state-changing route handler runs. Pure, so it is unit tested.
 */
export interface OriginHeaders {
  origin: string | null;
  secFetchSite: string | null;
}

export function isSameOriginRequest(h: OriginHeaders, appOrigin: string): boolean {
  if (h.origin) {
    if (h.origin === "null") return false;
    try {
      return new URL(h.origin).origin === appOrigin;
    } catch {
      return false;
    }
  }
  // Older browsers may omit Origin on same-origin POSTs; Fetch Metadata still says so.
  return h.secFetchSite === "same-origin";
}

/**
 * The custom header that browser code sends with every state-changing or
 * rate-limited fetch to a route handler. A cross-site form cannot set a
 * custom header, and a cross-site fetch that sets one needs a CORS preflight
 * that this app never answers, so its presence proves the request came from
 * this site's own scripts (Part 10).
 */
export const CSRF_HEADER = "x-somatrix-request";
export const CSRF_HEADER_VALUE = "1";

export interface RouteRequestHeaders extends OriginHeaders {
  host: string | null;
  forwardedHost: string | null;
  csrfHeader: string | null;
}

/**
 * CSRF check for route handlers that change state or use cookies: Origin
 * (or Fetch Metadata) is this site, the Host the request was sent to is
 * APP_URL's host, and the custom header is present.
 */
export function isTrustedRouteRequest(h: RouteRequestHeaders, appOrigin: string): boolean {
  if (!isSameOriginRequest(h, appOrigin)) return false;
  const appHost = new URL(appOrigin).host.toLowerCase();
  const host = (h.forwardedHost?.split(",")[0] ?? h.host ?? "").trim().toLowerCase();
  if (host !== appHost) return false;
  return h.csrfHeader === CSRF_HEADER_VALUE;
}
