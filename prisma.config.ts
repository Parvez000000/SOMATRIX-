/**
 * Prisma CLI configuration (migrate, generate, seed).
 *
 * Migrations run with MIGRATION_DATABASE_URL, a privileged role that owns the
 * tables. The running app uses DATABASE_URL, a least-privilege role that
 * cannot create or drop tables. See docs/DATABASE.md.
 */
import { defineConfig } from "prisma/config";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // File is optional.
  }
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node --conditions=react-server --import tsx prisma/seed.ts",
  },
  datasource: {
    // Only migration commands need a URL; `prisma generate` does not.
    url: process.env.MIGRATION_DATABASE_URL ?? "",
  },
});
