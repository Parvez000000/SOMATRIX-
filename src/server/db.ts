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
  // Query logging stays off: queries can carry personal data.
  return new PrismaClient({ adapter, log: ["warn", "error"] });
}

export const db: PrismaClient = globalForPrisma.somatrixPrisma ?? createClient();

if (env.APP_ENV === "development") globalForPrisma.somatrixPrisma = db;

export type Db = PrismaClient;
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
