/**
 * Part 7: static checks that every /admin page, action and route handler is
 * ADMIN-only on the server, and every /ops page and action is limited to
 * REPRESENTATIVE and ADMIN. The repositories check the policy again (see
 * tests/db/operations.test.ts); this guards against a new file forgetting
 * the first check.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "src", "app");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const adminFiles = files(join(ROOT, "admin"));
const opsFiles = files(join(ROOT, "ops"));
const practitionerFiles = files(join(ROOT, "practitioner"));

/** Exported async functions in a "use server" file, with their bodies. */
function exportedActions(source: string): { name: string; body: string }[] {
  const out: { name: string; body: string }[] = [];
  const re = /export async function (\w+)\s*\(/g;
  const starts = [...source.matchAll(re)];
  starts.forEach((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1]!.index : source.length;
    out.push({ name: m[1]!, body: source.slice(m.index, end) });
  });
  return out;
}

const ADMIN_ONLY = /requireRoleOr404\(\["ADMIN"\]\)|roles: ADMIN\b/;
const ADMIN_CONST = /const ADMIN = \["ADMIN"\] as const;/;
const OPS_ONLY =
  /requireRoleOr404\(\[\s*"ADMIN",\s*"REPRESENTATIVE"\s*\]\)|requireRoleOr404\(OPS\)|roles: OPS\b/;
const OPS_CONST = /const OPS = \["REPRESENTATIVE", "ADMIN"\] as const;/;

describe("/admin is ADMIN-only on the server", () => {
  const pages = adminFiles.filter((f) => f.endsWith("page.tsx"));
  it.each(pages.map((f) => relative(ROOT, f)))('%s checks requireRoleOr404(["ADMIN"])', (rel) => {
    const src = readFileSync(join(ROOT, rel), "utf8");
    expect(src).toMatch(/requireRoleOr404\(\["ADMIN"\]\)/);
    // No other role list is ever passed.
    for (const m of src.matchAll(/requireRoleOr404\(([^)]*)\)/g)) expect(m[1]).toBe('["ADMIN"]');
  });

  const actionFiles = adminFiles.filter((f) => /actions\.ts$/.test(f));
  const actions = actionFiles.flatMap((f) => {
    const src = readFileSync(f, "utf8");
    return exportedActions(src).map((a) => ({ file: relative(ROOT, f), ...a, src }));
  });

  it("finds the admin actions", () => {
    expect(actions.length).toBeGreaterThan(20);
  });

  it.each(actions.map((a) => [`${a.file} ${a.name}`, a] as const))(
    "%s is ADMIN-only",
    (_label, a) => {
      expect(a.body).toMatch(ADMIN_ONLY);
      if (/roles: ADMIN\b/.test(a.body)) expect(a.src).toMatch(ADMIN_CONST);
    },
  );

  it("route handlers check the ADMIN-only policy", () => {
    const routes = adminFiles.filter((f) => f.endsWith("route.ts"));
    expect(routes.length).toBeGreaterThan(0);
    for (const f of routes) {
      const src = readFileSync(f, "utf8");
      expect(src).toMatch(/can\(actor, "reconciliation\.read"|requireRoleOr404\(\["ADMIN"\]\)/);
      expect(src).not.toMatch(/export async function (POST|PUT|PATCH|DELETE)/);
    }
  });
});

describe("/ops is limited to REPRESENTATIVE and ADMIN on the server", () => {
  const pages = opsFiles.filter((f) => f.endsWith("page.tsx"));
  it.each(pages.map((f) => relative(ROOT, f)))("%s checks the operations roles", (rel) => {
    expect(readFileSync(join(ROOT, rel), "utf8")).toMatch(OPS_ONLY);
  });

  const src = readFileSync(join(ROOT, "ops", "actions.ts"), "utf8");
  it.each(exportedActions(src).map((a) => [a.name, a] as const))(
    "%s checks the operations roles (or the stricter ADMIN-only check)",
    (_n, a) => {
      expect(a.body).toMatch(new RegExp(`${OPS_ONLY.source}|${ADMIN_ONLY.source}`));
      expect(src).toMatch(OPS_CONST);
    },
  );
});

describe("/practitioner is PRACTITIONER-only on the server (Part 8)", () => {
  const pages = practitionerFiles.filter((f) => f.endsWith("page.tsx"));
  it.each(pages.map((f) => relative(ROOT, f)))("%s checks the PRACTITIONER role", (rel) => {
    const src = readFileSync(join(ROOT, rel), "utf8");
    expect(src).toMatch(/requireRoleOrLogin\(\["PRACTITIONER"\]\)/);
    for (const m of src.matchAll(/requireRole\w*\(([^)]*)\)/g))
      expect(m[1]).toBe('["PRACTITIONER"]');
  });

  const actionFiles = practitionerFiles.filter((f) => /actions\.ts$/.test(f));
  const actions = actionFiles.flatMap((f) => {
    const src = readFileSync(f, "utf8");
    return exportedActions(src).map((a) => ({ file: relative(ROOT, f), ...a, src }));
  });

  it("finds the practitioner actions", () => {
    expect(actions.length).toBeGreaterThanOrEqual(6);
  });

  it.each(actions.map((a) => [`${a.file} ${a.name}`, a] as const))(
    "%s is PRACTITIONER-only",
    (_label, a) => {
      expect(a.body).toMatch(/roles: ROLES\b/);
      expect(a.src).toMatch(/const ROLES = \["PRACTITIONER"\] as const;/);
    },
  );

  it("the maps link opens in a new tab without an opener, and nothing is embedded", () => {
    const src = practitionerFiles.map((f) => readFileSync(f, "utf8")).join("\n");
    expect(src).toMatch(
      /href=\{safeHref\(d\.mapsUrl\)\}\s+target="_blank"\s+rel="noopener noreferrer"/,
    );
    expect(src).not.toMatch(/<iframe|maps\/embed/i);
  });
});

describe("no personal data in staff URLs", () => {
  it("staff links and filters never carry a mobile number, name or address", () => {
    for (const f of [...adminFiles, ...opsFiles, ...practitionerFiles]) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/href=\{`([^`]*)`\}/g)) {
        if (m[1]!.startsWith("tel:")) continue; // a tap-to-call link, not a page address
        expect(m[1], relative(ROOT, f)).not.toMatch(/mobile|phone|name|address|email/i);
      }
      for (const m of s.matchAll(/<form method="get"[\s\S]*?<\/form>/g)) {
        expect(m[0], relative(ROOT, f)).not.toMatch(
          /name="(mobile|phone|contactName|address|email)"/,
        );
      }
    }
  });
});
