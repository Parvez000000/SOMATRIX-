#!/usr/bin/env node
/**
 * npm run check:headers [-- <base-url>]
 *
 * Requests key pages from a RUNNING build (default http://localhost:3000, or
 * CHECK_HEADERS_URL, or the first argument) and checks the Part 11 security
 * headers on each response. Exits 1 on any problem. Read-only: GET and
 * OPTIONS requests only, no cookies. See docs/SECURITY_HEADERS.md.
 */
const base = (process.argv[2] ?? process.env.CHECK_HEADERS_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);
const https = base.startsWith("https://");
const TURNSTILE = "https://challenges.cloudflare.com";

/** path, expected status, whether it is an HTML page that needs the full CSP. */
const TARGETS = [
  { path: "/", status: 200, html: true },
  { path: "/services", status: 200, html: true },
  { path: "/book", status: 200, html: true },
  { path: "/contact", status: 200, html: true },
  { path: "/track", status: 200, html: true },
  { path: "/login", status: 200, html: true },
  { path: "/signup", status: 200, html: true },
  { path: "/reset-password", status: 200, html: true, referrer: "no-referrer" },
  { path: "/account", status: 303, html: false },
  { path: "/admin", status: 404, html: false },
  { path: "/api/coverage-check", status: 405, html: false, api: true },
];

const problems = [];
const fail = (path, msg) => problems.push(`${path}: ${msg}`);

function directives(csp) {
  const map = new Map();
  for (const part of csp.split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) map.set(name.toLowerCase(), values);
  }
  return map;
}

function checkCommon(path, h, opts = {}) {
  const expect = (name, value) => {
    const got = h.get(name);
    if (got !== value) fail(path, `${name} should be "${value}", got "${got ?? "(missing)"}"`);
  };
  expect("strict-transport-security", "max-age=31536000; includeSubDomains");
  expect("x-content-type-options", "nosniff");
  expect("referrer-policy", opts.referrer ?? "strict-origin-when-cross-origin");
  expect("cross-origin-opener-policy", "same-origin");
  expect("x-frame-options", "DENY");
  const pp = h.get("permissions-policy") ?? "";
  for (const feature of ["camera", "microphone", "geolocation", "payment", "usb"]) {
    if (!pp.includes(`${feature}=()`)) fail(path, `Permissions-Policy must disable ${feature}`);
  }
  if (h.has("x-powered-by")) fail(path, "X-Powered-By must not be sent");
  for (const name of ["access-control-allow-origin", "access-control-allow-credentials"]) {
    if (h.has(name)) fail(path, `${name} must not be sent`);
  }
}

function checkCsp(path, h, nonces) {
  const csp = h.get("content-security-policy");
  if (!csp) return fail(path, "Content-Security-Policy missing");
  const d = directives(csp);
  const scripts = d.get("script-src") ?? [];
  const nonce = scripts.find((s) => s.startsWith("'nonce-"));
  if (!nonce) fail(path, "script-src has no nonce");
  else if (nonces.has(nonce)) fail(path, "nonce repeated across requests");
  else nonces.add(nonce);
  for (const s of scripts) {
    if (["'unsafe-inline'", "'unsafe-eval'", "*", "https:", "http:", "data:"].includes(s)) {
      fail(path, `script-src must not allow ${s}`);
    }
    if (/^https?:\/\//.test(s) && s !== TURNSTILE) fail(path, `script-src allows ${s}`);
  }
  const want = {
    "default-src": ["'self'"],
    "style-src": ["'self'"],
    "img-src": ["'self'", "data:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'"],
    "frame-src": [TURNSTILE],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    // Sign in with Google: the no-JavaScript redirect after "Continue with Google".
    "form-action": ["'self'", "https://accounts.google.com"],
    "frame-ancestors": ["'none'"],
  };
  for (const [name, values] of Object.entries(want)) {
    const got = (d.get(name) ?? []).join(" ");
    if (got !== values.join(" "))
      fail(path, `${name} should be "${values.join(" ")}", got "${got}"`);
  }
  if (https && !d.has("upgrade-insecure-requests")) fail(path, "upgrade-insecure-requests missing");
  return nonce;
}

async function main() {
  console.log(
    `check:headers against ${base}${https ? "" : " (http: upgrade-insecure-requests not expected)"}`,
  );
  const nonces = new Set();
  for (const t of TARGETS) {
    let res;
    try {
      res = await fetch(base + t.path, {
        redirect: "manual",
        cache: "no-store",
        headers: { Accept: "text/html,*/*" },
      });
    } catch (err) {
      console.error(`Could not reach ${base}${t.path}: ${err.message}. Is the build running?`);
      process.exit(1);
    }
    const h = res.headers;
    if (res.status !== t.status) fail(t.path, `status ${res.status}, expected ${t.status}`);
    checkCommon(t.path, h, t);
    const cc = h.get("cache-control") ?? "";
    if (!cc.includes("no-store")) fail(t.path, `Cache-Control must include no-store, got "${cc}"`);
    if (t.html) {
      const nonce = checkCsp(t.path, h, nonces);
      const body = await res.text();
      if (nonce && !body.includes(`nonce="${nonce.slice(7, -1)}"`)) {
        fail(t.path, "page scripts do not carry the header's nonce");
      }
      const inline = [...body.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*\bnonce=)[^>]*>/g)];
      // React's fixed shell script is allowed by hash in the CSP; anything else must be nonced.
      const unexpected = inline.filter((m) => {
        const end = body.indexOf("</script>", m.index);
        const text = body.slice(m.index + m[0].length, end);
        return text !== "requestAnimationFrame(function(){$RT=performance.now()});";
      });
      if (unexpected.length) fail(t.path, `${unexpected.length} inline script(s) without a nonce`);
    } else if (!h.get("content-security-policy")) {
      fail(t.path, "Content-Security-Policy missing");
    }
    if (t.api && !/^default-src 'none'/.test(h.get("content-security-policy") ?? "")) {
      fail(t.path, "API responses should have default-src 'none'");
    }
  }

  // A static asset gets the same headers (no CSP needed).
  const home = await (await fetch(base + "/")).text();
  const asset = /<script[^>]*src="(\/_next\/static\/[^"]+)"/.exec(home)?.[1];
  if (!asset) fail("/_next/static", "no static script found on the home page");
  else {
    const res = await fetch(base + asset);
    checkCommon(asset, res.headers);
  }

  // CORS: same-origin only, preflight refused.
  const pre = await fetch(base + "/api/coverage-check", {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
  });
  if (pre.status !== 405) fail("OPTIONS /api/coverage-check", `status ${pre.status}, expected 405`);
  if (pre.headers.has("access-control-allow-origin")) {
    fail("OPTIONS /api/coverage-check", "must not send Access-Control-Allow-Origin");
  }

  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n  - ${problems.join("\n  - ")}`);
    process.exit(1);
  }
  console.log(`All header checks passed (${TARGETS.length + 2} responses).`);
}

await main();
