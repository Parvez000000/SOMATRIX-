/**
 * Start-up check that the app connects with a least-privilege role
 * (docs/DATABASE.md). Run from src/instrumentation.ts outside development.
 *
 * TLS is checked on the app's own socket, not with pg_stat_ssl: providers such
 * as Neon end TLS at their proxy, so inside the database every session looks
 * unencrypted even when the app's connection is not.
 */
import "server-only";

import type { TLSSocket } from "node:tls";

import pg from "pg";

import { env } from "@/lib/env";
import { db } from "@/server/db";

interface PrivilegeRow {
  rolsuper: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolbypassrls: boolean;
  can_create_in_schema: boolean;
  owned_tables: number;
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
             WHERE schemaname = 'public' AND tableowner = current_user) AS owned_tables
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
  if (opts.requireSsl && !(await connectsWithTls()))
    problems.push("the database connection is not using TLS");
  return { problems };
}

/** Opens one connection the way the app does and reports whether its socket is encrypted. */
async function connectsWithTls(): Promise<boolean> {
  const client = new pg.Client({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 10_000,
  });
  // Without a listener a dropped connection would crash the process.
  client.on("error", () => {});
  try {
    await client.connect();
    const { stream } = (client as unknown as { connection: { stream: Partial<TLSSocket> } })
      .connection;
    return stream.encrypted === true;
  } finally {
    await client.end().catch(() => {});
  }
}
