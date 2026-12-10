import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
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
