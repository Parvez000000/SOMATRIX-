#!/usr/bin/env node
/**
 * Fails if any source file uses Prisma's unsafe raw SQL APIs
 * ($queryRawUnsafe, $executeRawUnsafe) or Prisma.raw. Use the tagged-template
 * forms ($queryRaw`...`, $executeRaw`...`), which are parameterized.
 * Also refuses node-postgres queries built with ${...} in a template literal.
 * CLAUDE.md security rule 9. Runs in CI and in `npm run lint`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SCAN = ["src", "scripts", "prisma", "tests"];
const SKIP_DIRS = new Set(["node_modules", ".next", "generated", "migrations"]);
const EXT = /\.(c|m)?(t|j)sx?$/;
const SELF = relative(ROOT, new URL(import.meta.url).pathname);
const BANNED = /\$queryRawUnsafe|\$executeRawUnsafe|\bPrisma\.raw\s*\(/;
// node-postgres: a query built from a template literal with ${...} (Part 10).
// Values must go in the parameter array ($1, $2 ...). A line that only puts a
// fixed constant (a test database name in DDL) in place may carry the marker
// "sql-constant" in a comment.
const STRING_BUILT = /\.query\(\s*`[^`]*\$\{/;

const hits = [];
function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (EXT.test(name) && relative(ROOT, path) !== SELF) {
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (BANNED.test(line)) hits.push(`${relative(ROOT, path)}:${i + 1}`);
          else if (STRING_BUILT.test(line) && !line.includes("sql-constant")) {
            hits.push(`${relative(ROOT, path)}:${i + 1} (string-built query)`);
          }
        });
    }
  }
}
SCAN.forEach((d) => walk(join(ROOT, d)));

if (hits.length > 0) {
  console.error("Unsafe raw SQL is not allowed (use $queryRaw`...` tagged templates):");
  hits.forEach((h) => console.error(`  ${h}`));
  process.exit(1);
}
console.log("check-unsafe-sql: no unsafe raw SQL found.");
