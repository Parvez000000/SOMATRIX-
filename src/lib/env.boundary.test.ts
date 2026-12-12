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

  // Part 12: every module that reads secrets marks itself server-only, so
  // the build fails if it is ever pulled into a browser bundle.
  it("every module that imports the server env imports server-only itself", () => {
    const offenders = sourceFiles(root).filter((file) => {
      const code = readFileSync(file, "utf8");
      const readsEnv = /from\s+["'](@\/lib\/env|\.\/env|\.\.\/env)["']/.test(code);
      return readsEnv && !/^import ["']server-only["'];$/m.test(code);
    });
    expect(offenders).toEqual([]);
  });

  it("only the env modules and instrumentation read process.env", () => {
    const allowed = new Set([
      "lib/env.ts",
      "lib/env.schema.ts",
      "lib/public-env.ts",
      "instrumentation.ts",
    ]);
    const offenders = sourceFiles(root)
      .filter((file) => !file.includes(`${join("src", "generated")}`))
      .filter((file) =>
        /process\.env\b/.test(readFileSync(file, "utf8").replace(/^\s*(\*|\/\/).*$/gm, "")),
      )
      .map((file) =>
        file
          .slice(root.length + 1)
          .split("\\")
          .join("/"),
      )
      .filter((rel) => !allowed.has(rel));
    expect(offenders).toEqual([]);
  });

  it("no client component imports a server-only module", () => {
    const resolve = (spec: string): string | null => {
      const base = join(root, spec.slice(2));
      for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
        try {
          if (statSync(base + ext).isFile()) return base + ext;
        } catch {
          // try the next extension
        }
      }
      return null;
    };
    const offenders: string[] = [];
    for (const file of sourceFiles(root)) {
      const code = readFileSync(file, "utf8");
      if (!/^\s*["']use client["']/.test(code)) continue;
      for (const m of code.matchAll(/from\s+["'](@\/[^"']+)["']/g)) {
        const target = resolve(m[1]!);
        if (target && /^import ["']server-only["'];$/m.test(readFileSync(target, "utf8"))) {
          offenders.push(`${file} -> ${m[1]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
