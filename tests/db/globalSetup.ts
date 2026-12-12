/**
 * Creates a fresh test database the same way production is set up:
 * scripts/db/roles.sql, `prisma migrate deploy` as somatrix_migrator, then
 * scripts/db/app-grants.sql. Tests then connect AS somatrix_app, so the
 * least-privilege grants are exercised for real.
 *
 * Needs TEST_ADMIN_DATABASE_URL (a superuser on a throwaway server, for
 * example the CI Postgres service) and the `psql` client.
 */
import { execFileSync } from "node:child_process";

import { Client } from "pg";
import type { TestProject } from "vitest/node";

const TEST_DB = "somatrix_test";

declare module "vitest" {
  export interface ProvidedContext {
    db: { appUrl: string; ownerUrl: string } | null;
  }
}

function withRole(url: URL, role: string): string {
  const u = new URL(url);
  u.searchParams.set("options", `-c role=${role}`);
  return u.toString();
}

export default async function setup(project: TestProject) {
  const admin = process.env.TEST_ADMIN_DATABASE_URL;
  if (!admin) {
    if (process.env.CI) throw new Error("TEST_ADMIN_DATABASE_URL is required in CI");
    console.warn("[db tests] TEST_ADMIN_DATABASE_URL not set: database tests are skipped.");
    project.provide("db", null);
    return;
  }

  const client = new Client({ connectionString: admin });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`); // sql-constant
  await client.query(`CREATE DATABASE ${TEST_DB}`); // sql-constant
  await client.end();

  const testUrl = new URL(admin);
  testUrl.pathname = `/${TEST_DB}`;

  execFileSync(
    "psql",
    [
      testUrl.toString(),
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-v",
      `db=${TEST_DB}`,
      "-f",
      "scripts/db/roles.sql",
    ],
    { stdio: "inherit" },
  );

  const migratorUrl = withRole(testUrl, "somatrix_migrator");
  const env = { ...process.env, MIGRATION_DATABASE_URL: migratorUrl };
  execFileSync("npx", ["prisma", "migrate", "deploy"], { env, stdio: "pipe" });
  execFileSync("npx", ["prisma", "db", "execute", "--file", "scripts/db/app-grants.sql"], {
    env,
    stdio: "pipe",
  });

  project.provide("db", {
    appUrl: withRole(testUrl, "somatrix_app"),
    ownerUrl: migratorUrl,
  });
}
