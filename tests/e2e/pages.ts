import { PUBLIC_PATHS } from "../../src/lib/publicPaths";

/** Every public page, plus pages that are public but not in the sitemap. */
export const ALL_PUBLIC_PAGES = [
  ...PUBLIC_PATHS,
  "/book",
  "/book/received",
  "/track",
  "/design-system",
  "/this-page-does-not-exist",
] as const;

/** Words that must never appear on a public page (CLAUDE.md hard rules). */
export const BANNED =
  /wet[\s_\-‐-―]*cupping|hijama|teleconsult|video[\s-]*call|meeting[\s-]*link|online[\s-]*consultation/i;
