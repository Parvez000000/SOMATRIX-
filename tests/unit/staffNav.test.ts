/**
 * The staff navigation (src/components/staff/staffNav.ts): a representative
 * is never shown an /admin link, every staff page is reachable from the
 * menu, and a detail page highlights its list. Showing a link is not access:
 * tests/unit/staffAreas.test.ts checks the server-side role checks.
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { activeStaffLink, staffNavFor } from "@/components/staff/staffNav";

const APP = join(__dirname, "..", "..", "src", "app");

/** Routes of the non-dynamic page.tsx files under a folder ("/admin/services"). */
function staticRoutes(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === "page.tsx") {
        const route = `/${relative(APP, d).split(sep).join("/")}`;
        if (!route.includes("[")) out.push(route);
      }
    }
  };
  walk(dir);
  return out.sort();
}

const hrefs = (role: Parameters<typeof staffNavFor>[0]) =>
  staffNavFor(role).flatMap((g) => g.links.map((l) => l.href));

describe("staff navigation", () => {
  it("shows a representative only /ops links", () => {
    const links = hrefs("REPRESENTATIVE");
    expect(links.length).toBeGreaterThan(0);
    for (const h of links) expect(h).toMatch(/^\/ops(\/|$)/);
  });

  it("shows practitioners and customers nothing", () => {
    expect(staffNavFor("PRACTITIONER")).toEqual([]);
    expect(staffNavFor("CUSTOMER")).toEqual([]);
  });

  it("links every /admin and /ops page for an admin, each once", () => {
    const links = hrefs("ADMIN");
    expect(new Set(links).size).toBe(links.length);
    const pages = [...staticRoutes(join(APP, "admin")), ...staticRoutes(join(APP, "ops"))];
    expect([...links].sort()).toEqual(pages);
  });

  it("links every /ops page for a representative", () => {
    expect([...hrefs("REPRESENTATIVE")].sort()).toEqual(staticRoutes(join(APP, "ops")));
  });

  it("merges groups with the same heading", () => {
    const headings = staffNavFor("ADMIN").map((g) => g.heading);
    expect(new Set(headings).size).toBe(headings.length);
  });

  it("highlights the closest page, so a detail page highlights its list", () => {
    const groups = staffNavFor("ADMIN");
    const at = (p: string) => activeStaffLink(groups, p)?.link.href ?? null;
    expect(at("/ops")).toBe("/ops");
    expect(at("/ops/requests/7b0c1d5e-0000-4000-8000-000000000000")).toBe("/ops");
    expect(at("/ops/practitioners/abc")).toBe("/ops/practitioners");
    expect(at("/admin")).toBe("/admin");
    expect(at("/admin/messages/abc")).toBe("/admin/messages");
    expect(at("/admin-other")).toBeNull();
    expect(at("/account")).toBeNull();
  });
});
