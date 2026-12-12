/**
 * The Prisma client. Only src/server/repositories (and scripts) may import
 * this: UI components and route handlers go through repositories.
 *
 * Connects with DATABASE_URL, the least-privilege app role. TLS is required
 * outside development (enforced in src/lib/env.schema.ts).
 */
import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";
import { env } from "@/lib/env";

const globalForPrisma = globalThis as unknown as { somatrixPrisma?: PrismaClient };

function createClient(): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 10_000,
  });
  // Part 12: only warnings and errors, and only what cannot carry personal
  // data. Query logging stays off (queries and their parameters can hold
  // addresses, mobile numbers and health text). Error messages can quote a
  // query's arguments, so they are reduced to the target and error code.
  const client = new PrismaClient({
    adapter,
    errorFormat: "minimal",
    log: [
      { emit: "event", level: "warn" },
      { emit: "event", level: "error" },
    ],
  });
  client.$on("warn", (e) => console.warn(`[prisma] warning target=${safeTarget(e.target)}`));
  client.$on("error", (e) => console.error(`[prisma] error target=${safeTarget(e.target)}`));
  return client;
}

/** A Prisma log target is a component name such as "query" or "engine"; never print anything else. */
export function safeTarget(target: unknown): string {
  return typeof target === "string" && /^[\w.:-]{1,40}$/.test(target) ? target : "unknown";
}

export const db: PrismaClient = globalForPrisma.somatrixPrisma ?? createClient();

if (env.APP_ENV === "development") globalForPrisma.somatrixPrisma = db;

export type Db = PrismaClient;
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
