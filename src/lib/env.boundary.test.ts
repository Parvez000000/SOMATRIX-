import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}

describe("server env boundary", () => {
  it("src/lib/env.ts imports server-only before anything else", () => {
    const code = readFileSync(join(root, "lib/env.ts"), "utf8");
    const firstImport = code.match(/^import .*$/m)?.[0];
    expect(firstImport).toBe('import "server-only";');
  });

  it("public-env does not import the server env", () => {
    const code = readFileSync(join(root, "lib/public-env.ts"), "utf8");
    expect(code).not.toMatch(/from\s+["'](\.\/env|@\/lib\/env)(\.schema)?["']/);
    expect(code).not.toMatch(/process\.env\.(?!NEXT_PUBLIC_)/);
  });

  it("no client component imports the server env", () => {
    const offenders = sourceFiles(root).filter((file) => {
      const code = readFileSync(file, "utf8");
      const isClient = /^\s*["']use client["']/.test(code);
      return isClient && /from\s+["']@\/lib\/env(\.schema)?["']/.test(code);
    });
    expect(offenders).toEqual([]);
  });
});
