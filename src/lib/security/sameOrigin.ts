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
