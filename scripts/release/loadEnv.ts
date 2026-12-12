/**
 * Loads environment files for the release checks the same way `next build`
 * and `next start` do (production mode): variables already set in the real
 * environment win, then `.env.production.local`, `.env.local`,
 * `.env.production`, `.env`. On a hosting platform there are no files and
 * everything comes from the dashboard (docs/DEPLOYMENT.md).
 *
 * Never prints a value.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

export const PRODUCTION_ENV_FILES = [
  ".env.production.local",
  ".env.local",
  ".env.production",
  ".env",
] as const;

export type EnvSource = Record<string, string | undefined>;

/** Parse one env file. Returns null when it does not exist. */
export function readEnvFile(path: string): Record<string, string> | null {
  if (!existsSync(path)) return null;
  return parseEnv(readFileSync(path, "utf8")) as Record<string, string>;
}

/**
 * Returns a merged copy (process.env is not changed) and the files used.
 * NODE_ENV defaults to "production" because `next build` / `next start` set it.
 */
export function loadReleaseEnv(
  cwd = process.cwd(),
  base: EnvSource = process.env,
): { env: EnvSource; files: string[] } {
  const env: EnvSource = { ...base };
  const files: string[] = [];
  for (const name of PRODUCTION_ENV_FILES) {
    const parsed = readEnvFile(join(cwd, name));
    if (!parsed) continue;
    files.push(name);
    for (const [key, value] of Object.entries(parsed)) {
      if (env[key] === undefined) env[key] = value;
    }
  }
  env.NODE_ENV ??= "production";
  return { env, files };
}
