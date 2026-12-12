#!/usr/bin/env node
/**
 * npm run check:exposed [-- <base-url>]
 *
 * Part 12: proves the production build serves no private files, source maps
 * or debug endpoints, and that staff areas stay closed without a session.
 *
 * With no URL it starts the existing production build itself (`next start`
 * on a free local port, with the current environment and .env files, the
 * way `next start` loads them), runs the checks and stops it. Run
 * `npm run build` first. With a URL it checks that running site instead
 * (read-only: GET requests, no cookies).
 *
 * Every path must answer 404 (or a redirect to /login for the account area).
 * Works on Windows, macOS and Linux.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { parseEnv } from "node:util";

const argUrl = process.argv.slice(2).find((a) => /^https?:\/\//.test(a));

/** Paths that must never be served: 404 only. */
const MUST_404 = [
  "/.env",
  "/.env.local",
  "/.env.production",
  "/.env.example",
  "/.git/config",
  "/.git/HEAD",
  "/.gitignore",
  "/package.json",
  "/package-lock.json",
  "/next.config.ts",
  "/tsconfig.json",
  "/prisma/schema.prisma",
  "/prisma/seed.ts",
  "/prisma/migrations/",
  "/docs/",
  "/docs/DEPLOYMENT.md",
  "/scripts/",
  "/scripts/create-admin.ts",
  "/src/lib/env.ts",
  "/uploads/",
  "/backups/",
  "/backup.zip",
  "/backup.sql",
  "/dump.sql",
  "/.dev-outbox/",
  "/.dev-storage/",
  "/.next/",
  "/.next/server/app/index.html",
  "/.next/prerender-manifest.json",
  "/.next/server/preview-props.json",
  "/_next/",
  "/_next/static/",
  "/_next/server/",
  "/_next/static/chunks/main.js.map",
  "/_next/static/development/_buildManifest.js",
  "/_next/webpack-hmr",
  "/__nextjs_original-stack-frame",
  "/__nextjs_source-map",
  "/api/debug",
  "/api/test",
  "/api/seed",
  "/api/health/debug",
  "/admin",
  "/admin/settings",
  "/admin/audit",
  "/ops",
  "/ops/requests",
];

/** Signed-in areas for customers and practitioners: a redirect to /login (or 404). */
const LOGIN_OR_404 = ["/account", "/account/requests", "/practitioner", "/practitioner/visits"];

/** Signs of debug output in a response body. */
const DEBUG_SIGNS = [
  /\n\s+at\s+\S+\s+\(\S+:\d+:\d+\)/, // a stack frame
  /webpack-internal:|turbopack:\/\/\[project\]/i,
  /node_modules[\\/]/,
  /\/home\/|\/Users\/|[A-Z]:\\\\Users\\\\/,
  /PrismaClient\w*Error|Invalid `prisma\./,
];

/** APP_ENV as `next start` will see it (real environment first, then .env files). */
function appEnv() {
  if (process.env.APP_ENV) return process.env.APP_ENV;
  for (const name of [".env.production.local", ".env.local", ".env.production", ".env"]) {
    if (!existsSync(name)) continue;
    const value = parseEnv(readFileSync(name, "utf8")).APP_ENV;
    if (value) return value;
  }
  return "";
}

const problems = [];
const fail = (path, msg) => problems.push(`${path}: ${msg}`);

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitFor(url, child, ms = 60_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`the server exited with code ${child.exitCode}`);
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("the server did not start in time");
}

async function startServer() {
  if (!existsSync(join(".next", "BUILD_ID"))) {
    console.error("check:exposed: no production build found. Run `npm run build` first.");
    process.exit(1);
  }
  const port = await freePort();
  const nextBin = join("node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr = (stderr + d).slice(-4000);
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    await waitFor(`${base}/robots.txt`, child);
  } catch (err) {
    child.kill();
    console.error(`check:exposed: ${err.message}.\n${stderr}`);
    process.exit(1);
  }
  return { base, stop: () => child.kill() };
}

async function get(base, path, accept = "text/html") {
  const res = await fetch(base + path, { redirect: "manual", headers: { accept } });
  const body = res.status >= 300 && res.status < 400 ? "" : await res.text();
  return {
    status: res.status,
    location: res.headers.get("location") ?? "",
    body,
    headers: res.headers,
  };
}

function checkBody(path, body) {
  for (const re of DEBUG_SIGNS)
    if (re.test(body)) fail(path, `response looks like debug output (${re})`);
}

async function run(base) {
  for (const path of MUST_404) {
    let r = await get(base, path);
    // Next.js drops a trailing slash with a 308 to the same path; follow
    // that one hop only, then the path itself must be a 404.
    if (r.status === 308 && path.endsWith("/")) {
      const target = new URL(r.location, base);
      if (target.origin === new URL(base).origin && target.pathname === path.slice(0, -1)) {
        r = await get(base, target.pathname);
      }
    }
    if (r.status !== 404) fail(path, `expected 404, got ${r.status}`);
    checkBody(path, r.body);
  }
  for (const path of LOGIN_OR_404) {
    const r = await get(base, path);
    const toLogin =
      r.status >= 300 && r.status < 400 && new URL(r.location, base).pathname === "/login";
    if (!toLogin && r.status !== 404)
      fail(path, `expected a redirect to /login or 404, got ${r.status}`);
  }

  // Development-only pages are not part of staging or production builds.
  if (appEnv() !== "development") {
    const r = await get(base, "/design-system");
    if (r.status !== 404)
      fail("/design-system", `expected 404 outside development, got ${r.status}`);
  }

  // No source maps for any script or stylesheet the home page loads.
  const home = await get(base, "/");
  if (home.status !== 200) fail("/", `expected 200, got ${home.status}`);
  checkBody("/", home.body);
  const assets = [...home.body.matchAll(/["'](\/_next\/static\/[^"'?#]+\.(?:js|css))/g)].map(
    (m) => m[1],
  );
  if (assets.length === 0) fail("/", "found no /_next/static assets to check");
  for (const asset of [...new Set(assets)]) {
    const map = await get(base, `${asset}.map`, "*/*");
    if (map.status !== 404) fail(`${asset}.map`, `source map served (status ${map.status})`);
    const js = await get(base, asset, "*/*");
    if (/\/\/# sourceMappingURL=(?!data:)/.test(js.body)) fail(asset, "points to a source map");
    if (js.headers.get("sourcemap") || js.headers.get("x-sourcemap"))
      fail(asset, "sends a SourceMap header");
  }

  // robots.txt and the sitemap reveal nothing private.
  const robots = await get(base, "/robots.txt", "text/plain");
  const sitemap = await get(base, "/sitemap.xml", "application/xml");
  const PRIVATE =
    /\/(?:admin|ops|account|practitioner|api|login|invite|reset-password|verify-email|security)(?=[/<\s"?]|$)|\/track\//m;
  if (PRIVATE.test(robots.body.replace(/^Sitemap:.*$/gim, "")))
    fail("/robots.txt", "names a private area");
  if (PRIVATE.test(sitemap.body)) fail("/sitemap.xml", "lists a private page");

  // security.txt is published with a contact.
  const sec = await get(base, "/.well-known/security.txt", "text/plain");
  if (sec.status !== 200 || !/^Contact:/m.test(sec.body) || !/^Expires:/m.test(sec.body)) {
    fail("/.well-known/security.txt", `expected 200 with Contact and Expires, got ${sec.status}`);
  }
}

const server = argUrl ? null : await startServer();
const base = (argUrl ?? server.base).replace(/\/$/, "");
try {
  await run(base);
} catch (err) {
  problems.push(`could not finish: ${err.message}`);
} finally {
  server?.stop();
}

if (problems.length > 0) {
  console.error(`\ncheck:exposed failed against ${base}:\n  - ${problems.join("\n  - ")}\n`);
  process.exit(1);
}
console.log(
  `check:exposed passed against ${base}: no private files, source maps or debug output served.`,
);
