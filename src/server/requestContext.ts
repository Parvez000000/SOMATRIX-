/** Facts about the current request that are safe to store (no raw IP). */
export interface RequestContext {
  /** Keyed hash of the client IP, or null. */
  ipHash: string | null;
  /** Request id shown on error pages and written to the audit log. */
  requestId: string | null;
}

export const NO_CONTEXT: RequestContext = Object.freeze({ ipHash: null, requestId: null });
