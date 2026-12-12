/**
 * HTTP method allowlist and request body size limits (Part 11), checked in
 * src/proxy.ts before anything else runs. Pure, so unit tested. The same
 * table is documented in docs/API_INVENTORY.md; tests/unit/apiInventory.test.ts
 * checks that the two agree with the route handlers on disk.
 */

/** Route handlers under /api and the methods each one exports. */
export const API_ROUTE_METHODS: readonly { pattern: RegExp; path: string; methods: string[] }[] = [
  { pattern: /^\/api\/coverage-check$/, path: "/api/coverage-check", methods: ["POST"] },
  { pattern: /^\/api\/cron\/retention$/, path: "/api/cron/retention", methods: ["POST"] },
  {
    pattern: /^\/api\/cron\/credential-expiry$/,
    path: "/api/cron/credential-expiry",
    methods: ["POST"],
  },
  {
    pattern: /^\/api\/files\/photo\/[^/]+$/,
    path: "/api/files/photo/:practitionerId",
    methods: ["GET"],
  },
  {
    pattern: /^\/api\/files\/credential\/[^/]+\/[^/]+$/,
    path: "/api/files/credential/:credentialId/:index",
    methods: ["GET"],
  },
];

/** Largest request body accepted by an /api route (the pin code check sends ~20 bytes). */
export const API_BODY_LIMIT = 4 * 1024;
/** Largest server action body for ordinary forms. */
export const FORM_BODY_LIMIT = 256 * 1024 + 16 * 1024;
/** Pages whose forms upload a file (credential documents and photos, up to 5 MB). */
export const UPLOAD_PATH_PREFIXES = ["/admin/practitioners", "/practitioner/profile"] as const;
/** Matches experimental.serverActions.bodySizeLimit in next.config.ts. */
export const UPLOAD_BODY_LIMIT = 6 * 1024 * 1024;

const FORM_CONTENT_TYPES = [
  "multipart/form-data",
  "application/x-www-form-urlencoded",
  "text/plain",
];

export type MethodDecision =
  { kind: "allow" } | { kind: "methodNotAllowed"; allow: string[] } | { kind: "tooLarge" };

export interface RequestFacts {
  pathname: string;
  method: string;
  contentType: string | null;
  contentLength: string | null;
  /** The request carries Next.js's `Next-Action` header (a server action call). */
  isServerAction: boolean;
}

export function bodyLimitFor(pathname: string): number {
  if (pathname === "/api" || pathname.startsWith("/api/")) return API_BODY_LIMIT;
  const path = pathname.toLowerCase();
  if (UPLOAD_PATH_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
    return UPLOAD_BODY_LIMIT;
  }
  return FORM_BODY_LIMIT;
}

export function methodDecision(req: RequestFacts): MethodDecision {
  const method = req.method.toUpperCase();
  const isApi = req.pathname === "/api" || req.pathname.startsWith("/api/");
  let allow: string[];
  if (isApi) {
    const route = API_ROUTE_METHODS.find((r) => r.pattern.test(req.pathname));
    // Unknown API paths fall through to Next.js, which answers 404.
    if (!route)
      return method === "GET" || method === "HEAD"
        ? { kind: "allow" }
        : { kind: "methodNotAllowed", allow: ["GET", "HEAD"] };
    allow = route.methods.includes("GET") ? [...route.methods, "HEAD"] : route.methods;
    if (!allow.includes(method)) return { kind: "methodNotAllowed", allow };
  } else {
    // Pages: read with GET/HEAD; POST only for server actions (with
    // JavaScript, the Next-Action header; without, a plain form post).
    allow = ["GET", "HEAD", "POST"];
    if (method === "POST") {
      const type = (req.contentType ?? "").split(";")[0]!.trim().toLowerCase();
      if (!req.isServerAction && !FORM_CONTENT_TYPES.includes(type)) {
        return { kind: "methodNotAllowed", allow };
      }
    } else if (method !== "GET" && method !== "HEAD") {
      return { kind: "methodNotAllowed", allow };
    }
  }
  if (method === "POST") {
    // Next.js also caps server action bodies (next.config.ts) and the API
    // routes read with a hard limit (src/server/http/body.ts), so a missing
    // or false Content-Length cannot get round this.
    const length = Number(req.contentLength ?? "0");
    if (!Number.isFinite(length) || length < 0 || length > bodyLimitFor(req.pathname)) {
      return { kind: "tooLarge" };
    }
  }
  return { kind: "allow" };
}
