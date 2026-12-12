/**
 * File helpers for the release checks. Works without git (a hosting build
 * may not have the .git folder) and on Windows.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  "coverage",
  "test-results",
  "playwright-report",
  ".dev-outbox",
  ".dev-storage",
  "generated",
]);
const TEXT_FILE =
  /\.(?:[cm]?[jt]sx?|json|md|ya?ml|css|html?|txt|sql|prisma|toml|xml|svg|example|sh|ps1)$/i;

/** Forward-slash relative path, the same on Windows and Linux. */
export function toPosix(path: string): string {
  return path.split(sep).join("/");
}

/** Every file below `dir` (recursive), as absolute paths. */
export function walk(dir: string, skip: ReadonlySet<string> = SKIP_DIRS): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) return skip.has(name) ? [] : walk(full, skip);
    return st.isFile() ? [full] : [];
  });
}

/**
 * Text files in the repository: `git ls-files` when available (tracked and
 * not ignored), otherwise a walk that skips build output and dependencies.
 * Ignored files such as .env.local are never included.
 */
export function repositoryTextFiles(root = process.cwd()): string[] {
  let paths: string[];
  try {
    const out = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    paths = out
      .split("\0")
      .filter(Boolean)
      .map((p) => join(root, p));
  } catch {
    paths = walk(root).filter((p) => !/(^|[\\/])\.env(?!\.example$)/.test(relative(root, p)));
  }
  return paths.filter(
    (p) => existsSync(p) && (TEXT_FILE.test(p) || /(^|[\\/])\.[\w.-]+rc$|\.env\.example$/.test(p)),
  );
}

export function readText(path: string): string {
  return readFileSync(path, "utf8");
}

/** 1-based line number of a character index. */
export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}
