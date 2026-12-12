/**
 * Maps a server action id (the `Next-Action` header) to the exported name of
 * the action, from the manifest Next.js writes at build time (Part 11). Used
 * by src/proxy.ts with ./actionAccess.ts. If the manifest cannot be read,
 * every lookup answers null and the proxy refuses the call (fail closed).
 */
import "server-only";

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const CANDIDATES = [
  join(process.cwd(), ".next", "server", "server-reference-manifest.json"),
  // `next dev` builds into .next/dev.
  join(process.cwd(), ".next", "dev", "server", "server-reference-manifest.json"),
];

interface Manifest {
  node?: Record<string, { exportedName?: unknown }>;
}

let cache: { path: string; mtimeMs: number; names: Map<string, string> } | null = null;
let warned = false;

function load(): Map<string, string> | null {
  for (const path of CANDIDATES) {
    let mtimeMs: number;
    try {
      mtimeMs = statSync(path).mtimeMs;
    } catch {
      continue;
    }
    if (cache && cache.path === path && cache.mtimeMs === mtimeMs) return cache.names;
    try {
      const manifest = JSON.parse(readFileSync(path, "utf8")) as Manifest;
      const names = new Map<string, string>();
      for (const [id, entry] of Object.entries(manifest.node ?? {})) {
        if (typeof entry.exportedName === "string") names.set(id, entry.exportedName);
      }
      cache = { path, mtimeMs, names };
      return names;
    } catch {
      break;
    }
  }
  if (!warned) {
    warned = true;
    console.error("[proxy] server action manifest not readable: refusing server action calls");
  }
  return null;
}

export function actionNameFor(id: string): string | null {
  return load()?.get(id) ?? null;
}
