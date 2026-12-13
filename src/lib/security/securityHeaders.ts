/**
 * Security headers for every response (Part 11). Pure, so unit tested and
 * shared by src/proxy.ts (pages and API routes, with a per-request CSP
 * nonce), next.config.ts (static files) and scripts/check-headers.mjs's
 * expectations (docs/SECURITY_HEADERS.md).
 */

/** The only third-party host the browser may load from: Cloudflare Turnstile. */
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
/**
 * "Continue with Google" posts to this site, which answers with a redirect to
 * Google's sign-in page. Without JavaScript that redirect follows a form
 * submission, so form-action must allow Google's sign-in origin.
 */
const GOOGLE_SIGN_IN_ORIGIN = "https://accounts.google.com";

/**
 * React's streaming runtime writes one fixed inline script into prerendered
 * page shells (`requestAnimationFrame(function(){$RT=performance.now()})`).
 * Shells are built before any request, so they cannot carry the nonce; the
 * script is allowed by its hash instead. If a React upgrade changes it, the
 * end-to-end CSP test (tests/e2e/securityHeaders.spec.ts) fails and prints
 * the new hash.
 */
const REACT_SHELL_SCRIPT_HASHES = ["'sha256-7mu4H06fwDCjmnxxr/xNHyuQC6pLTHr4M2E4jXw5WZs='"];

export interface CspOptions {
  nonce: string;
  /**
   * `next dev` needs eval for React's debugging and inline styles for its
   * overlay, and drops upgrade-insecure-requests so the dev server can be
   * opened over plain http from another device on the LAN.
   */
  dev: boolean;
  /**
   * The site is served over https (APP_URL). Only then is
   * upgrade-insecure-requests added: on a plain-http local build, Chrome
   * would upgrade redirects (for example to /login) to https and fail.
   * Staging and production must use https, so they always get it.
   */
  https: boolean;
}

export function buildCsp({ nonce, dev, https }: CspOptions): string {
  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    [
      "script-src",
      "'self'",
      `'nonce-${nonce}'`,
      ...REACT_SHELL_SCRIPT_HASHES,
      TURNSTILE_ORIGIN,
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    ["style-src", "'self'", ...(dev ? ["'unsafe-inline'"] : [])],
    ["img-src", "'self'", "data:"],
    ["font-src", "'self'"],
    ["connect-src", "'self'", ...(dev ? ["ws:"] : [])],
    ["frame-src", TURNSTILE_ORIGIN],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'", GOOGLE_SIGN_IN_ORIGIN],
    ["frame-ancestors", "'none'"],
    ["manifest-src", "'self'"],
    ["worker-src", "'self'"],
  ];
  const parts = directives.map((d) => d.join(" "));
  if (https && !dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

/** A fresh, unguessable nonce (128 bits, base64). */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "browsing-topics=()",
  "interest-cohort=()",
].join(", ");

/** HSTS without preload: add `; preload` only once the founders confirm (docs/SECURITY_HEADERS.md). */
export const HSTS = "max-age=31536000; includeSubDomains";

/** Headers that are the same on every response (no nonce). */
export const STATIC_SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  { key: "Strict-Transport-Security", value: HSTS },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Origin-Agent-Cluster", value: "?1" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
];

/**
 * Pages opened from emailed links carry a token in the URL: never send it on
 * as a Referer (Part 3). Overrides the default Referrer-Policy.
 */
export const NO_REFERRER_PATHS = ["/verify-email", "/reset-password", "/invite"] as const;

/** Sets every security header on `headers`. Pass the CSP for HTML-capable responses. */
export function applySecurityHeaders(headers: Headers, pathname: string, csp: string | null): void {
  for (const { key, value } of STATIC_SECURITY_HEADERS) headers.set(key, value);
  if (NO_REFERRER_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    headers.set("Referrer-Policy", "no-referrer");
  }
  if (csp) headers.set("Content-Security-Policy", csp);
  // Never advertise the framework, never allow cross-origin reads.
  headers.delete("X-Powered-By");
  for (const name of [
    "Access-Control-Allow-Origin",
    "Access-Control-Allow-Credentials",
    "Access-Control-Allow-Methods",
    "Access-Control-Allow-Headers",
  ]) {
    headers.delete(name);
  }
}
