/**
 * Start-up check that the app connects with a least-privilege role
 * (docs/DATABASE.md). Run from src/instrumentation.ts outside development.
 */
import "server-only";

import { db } from "@/server/db";

interface PrivilegeRow {
  rolsuper: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolbypassrls: boolean;
  can_create_in_schema: boolean;
  owned_tables: number;
  ssl: boolean | null;
}

export interface PrivilegeReport {
  problems: string[];
}

export async function checkDatabasePrivileges(opts: {
  requireSsl: boolean;
}): Promise<PrivilegeReport> {
  const rows = await db.$queryRaw<PrivilegeRow[]>`
    SELECT r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls,
           has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_in_schema,
           (SELECT count(*)::int FROM pg_tables
             WHERE schemaname = 'public' AND tableowner = current_user) AS owned_tables,
           (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl
      FROM pg_roles r
     WHERE r.rolname = current_user`;
  const row = rows[0];
  const problems: string[] = [];
  if (!row) return { problems: ["could not read the database role"] };
  if (row.rolsuper) problems.push("the app database role is a superuser");
  if (row.rolcreatedb) problems.push("the app database role can create databases");
  if (row.rolcreaterole) problems.push("the app database role can create roles");
  if (row.rolbypassrls) problems.push("the app database role bypasses row-level security");
  if (row.can_create_in_schema) problems.push("the app database role can create tables");
  if (row.owned_tables > 0) problems.push("the app database role owns tables (it could drop them)");
  if (opts.requireSsl && row.ssl !== true)
    problems.push("the database connection is not using TLS");
  return { problems };
}
