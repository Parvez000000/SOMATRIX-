import "server-only";

import type { MetadataRoute } from "next";

import { env } from "@/lib/env";
import { PUBLIC_PATHS } from "@/lib/publicPaths";

/** Public pages only. Account, staff and token pages are never listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = new URL(env.APP_URL);
  return PUBLIC_PATHS.map((path) => ({
    url: new URL(path, base).toString(),
    changeFrequency: "monthly",
    priority: path === "/" ? 1 : 0.6,
  }));
}
