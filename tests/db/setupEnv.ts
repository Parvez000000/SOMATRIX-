/**
 * Per-worker env for database tests. Runs before any test module imports
 * @/lib/env. The app connects as somatrix_app (least privilege).
 */
import { randomBytes } from "node:crypto";

import { inject } from "vitest";

const db = inject("db");
if (db) {
  Object.assign(process.env, {
    APP_ENV: "development",
    NODE_ENV: "test",
    APP_URL: "http://localhost:3000",
    DATABASE_URL: db.appUrl,
    SESSION_SECRET: randomBytes(32).toString("base64"),
    FIELD_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    FIELD_ENCRYPTION_KEY_ID: "test1",
    PASSWORD_PEPPER: randomBytes(32).toString("base64"),
  });
}
