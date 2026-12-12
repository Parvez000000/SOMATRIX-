/**
 * Part 11: docs/API_INVENTORY.md must list every route handler (with its
 * exported methods) and every exported server action, and each action's
 * access must match src/server/http/actionAccess.ts, which src/proxy.ts
 * enforces. Adding an endpoint without documenting it fails here.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { ACTION_ACCESS, type ActionAccess } from "@/server/http/actionAccess";
import { API_ROUTE_METHODS } from "@/server/http/requestRules";

import { parseInventory } from "../e2e/inventory";

const ROOT = process.cwd();
const APP = join(ROOT, "src", "app");
const inventory = parseInventory(readFileSync(join(ROOT, "docs", "API_INVENTORY.md"), "utf8"));

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const files = walk(APP);
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

/** src/app/(public)/track/receipt/pdf/route.ts -> /track/receipt/pdf */
function routePath(file: string): string {
  const rel = relative(APP, file).split("/").slice(0, -1);
  return "/" + rel.filter((seg) => !/^\(.*\)$/.test(seg)).join("/");
}

const routeFiles = files.filter((f) => /\/route\.tsx?$/.test(f));
const actionFiles = files.filter(
  (f) => /\.tsx?$/.test(f) && /^"use server";/m.test(readFileSync(f, "utf8")),
);

function accessText(a: ActionAccess): string {
  return a.kind === "roles" ? [...a.roles].sort().join(", ") : a.kind;
}

describe("docs/API_INVENTORY.md", () => {
  it("lists every route handler with exactly its exported methods", () => {
    const onDisk = routeFiles.flatMap((file) => {
      const src = readFileSync(file, "utf8");
      return METHODS.filter((m) =>
        new RegExp(`export (async )?function ${m}\\b|export const ${m}\\b`).test(src),
      ).map((method) => `${method} ${routePath(file)}`);
    });
    const documented = inventory.routes.map((r) => `${r.method} ${r.path}`);
    expect(documented.sort()).toEqual(onDisk.sort());
  });

  it("every /api route's methods are in the proxy's method table", () => {
    for (const r of inventory.routes.filter((x) => x.path.startsWith("/api/"))) {
      const sample = r.path.replace(/\[[^\]]+\]/g, "x");
      const entry = API_ROUTE_METHODS.find((e) => e.pattern.test(sample));
      expect(entry?.methods, r.path).toContain(r.method);
    }
  });

  it("lists every exported server action, in the right file", () => {
    const onDisk = actionFiles.flatMap((file) => {
      const src = readFileSync(file, "utf8");
      return [...src.matchAll(/^export async function (\w+)/gm)].map(
        (m) => `${m[1]} ${relative(ROOT, file)}`,
      );
    });
    const documented = inventory.actions.map((a) => `${a.name} ${a.file}`);
    expect(documented.sort()).toEqual(onDisk.sort());
  });

  it("each action's access matches the table the proxy enforces", () => {
    const names = inventory.actions.map((a) => a.name);
    expect(Object.keys(ACTION_ACCESS).sort()).toEqual([...names].sort());
    for (const a of inventory.actions) {
      expect(a.access, a.name).toBe(accessText(ACTION_ACCESS[a.name]!));
    }
  });

  it("route handlers that need a session check it before acting", () => {
    for (const r of inventory.routes) {
      if (r.access === "public") continue;
      const file = routeFiles.find((f) => routePath(f) === r.path)!;
      const src = readFileSync(file, "utf8");
      if (r.access === "cron") expect(src, r.path).toMatch(/cronAuthorized\(/);
      else if (r.access === "grant") expect(src, r.path).toMatch(/readTrackingGrantCookie\(/);
      else expect(src, r.path).toMatch(/getActor\(\)/);
    }
  });
});
