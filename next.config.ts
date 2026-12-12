import type { NextConfig } from "next";

import { NO_REFERRER_PATHS, STATIC_SECURITY_HEADERS } from "./src/lib/security/securityHeaders";

/**
 * Development-only routes live in files named `page.dev.tsx`. They are part
 * of the app only when APP_ENV=development at build time, so they are never
 * built for staging or production (the page also checks APP_ENV at runtime).
 */
const devOnlyPages = process.env.APP_ENV === "development";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Part 12: never ship or serve source maps to browsers (npm run
  // check:bundle and check:exposed fail if a .map file appears).
  productionBrowserSourceMaps: false,
  pageExtensions: devOnlyPages ? ["tsx", "ts", "dev.tsx"] : ["tsx", "ts"],
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Credential documents and photos are at most 5 MB (checked again in
    // src/server/storage); allow a little room for the rest of the form.
    serverActions: { bodySizeLimit: "6mb" },
  },
  async headers() {
    // Security headers for every response, including static files that the
    // proxy does not see. Pages and API routes also get them (with the
    // per-request CSP) from src/proxy.ts. docs/SECURITY_HEADERS.md.
    return [
      { source: "/:path*", headers: [...STATIC_SECURITY_HEADERS] },
      // Pages opened from emailed links carry a token in the URL: never send
      // it on as a Referer.
      ...NO_REFERRER_PATHS.map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
