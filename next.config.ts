import type { NextConfig } from "next";

/**
 * Development-only routes live in files named `page.dev.tsx`. They are part
 * of the app only when APP_ENV=development at build time, so they are never
 * built for staging or production (the page also checks APP_ENV at runtime).
 */
const devOnlyPages = process.env.APP_ENV === "development";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  pageExtensions: devOnlyPages ? ["tsx", "ts", "dev.tsx"] : ["tsx", "ts"],
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    // Pages opened from emailed links carry a token in the URL: never send it
    // on as a Referer. (Full security headers come in Part 12.)
    const noReferrer = [{ key: "Referrer-Policy", value: "no-referrer" }];
    return ["/verify-email", "/reset-password", "/invite"].map((source) => ({
      source,
      headers: noReferrer,
    }));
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
