/**
 * Prepares the end-to-end test database exactly as production is set up
 * (roles, migrations, grants, seed), then adds test-only rows:
 *   - Chiropractic care and Dry cupping therapy are ACTIVE but have no
 *     approved practitioner, so the Services page must still hide them.
 *   - One coverage area, pin 110017, named "E2E test locality".
 * Test data only. Never run against a real database.
 */
import { execFileSync } from "node:child_process";

import pg from "pg";

import { E2E_DB, e2eUrls } from "./db.mjs";

const admin = process.env.TEST_ADMIN_DATABASE_URL;
if (!admin) {
  console.error(
    "Set TEST_ADMIN_DATABASE_URL (a superuser on a throwaway server) to run e2e tests.",
  );
  process.exit(1);
}
const urls = e2eUrls(admin);

const client = new pg.Client({ connectionString: admin });
await client.connect();
await client.query(`DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)`); // sql-constant
await client.query(`CREATE DATABASE ${E2E_DB}`); // sql-constant
await client.end();

execFileSync(
  "psql",
  [urls.base, "-q", "-v", "ON_ERROR_STOP=1", "-v", `db=${E2E_DB}`, "-f", "scripts/db/roles.sql"],
  {
    stdio: "inherit",
  },
);
const env = { ...process.env, MIGRATION_DATABASE_URL: urls.migrator, APP_ENV: "staging" };
execFileSync("npx", ["prisma", "migrate", "deploy"], { env, stdio: "pipe" });
execFileSync("npx", ["prisma", "db", "execute", "--file", "scripts/db/app-grants.sql"], {
  env,
  stdio: "pipe",
});
execFileSync("npx", ["prisma", "db", "seed"], { env, stdio: "pipe" });

const db = new pg.Client({ connectionString: urls.migrator });
await db.connect();
await db.query(
  `UPDATE "Service" SET "isActive" = true WHERE slug IN ('chiropractic-care', 'dry-cupping-therapy')`,
);
await db.query(
  `INSERT INTO "CoverageArea" (id, "pinCode", locality, district, "updatedAt")
   VALUES (gen_random_uuid(), '110017', 'E2E test locality', 'E2E test district', now())`,
);
await db.end();
console.log(`[e2e] database ${E2E_DB} ready`);
