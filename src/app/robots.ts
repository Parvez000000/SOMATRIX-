import type { MetadataRoute } from "next";

/**
 * Staff areas are deliberately NOT listed here (listing them would advertise
 * them). They are protected by authentication and marked noindex instead.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/" }] };
}
