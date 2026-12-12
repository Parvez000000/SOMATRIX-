import "server-only";

import type { MetadataRoute } from "next";

import { env } from "@/lib/env";

/**
 * Staff areas are deliberately NOT listed here (listing them would advertise
 * them). They are protected by authentication and marked noindex instead.
 * Only public pages appear in the sitemap.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: new URL("/sitemap.xml", env.APP_URL).toString(),
  };
}
