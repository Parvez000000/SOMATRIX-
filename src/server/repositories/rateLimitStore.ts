/**
 * Postgres sliding-window log for rate limiting (Part 11). Used when Redis is
 * not configured (local development, including Windows without Redis) and
 * as the fallback when Redis cannot be reached.
 *
 * One transaction per attempt: a transaction-level advisory lock on the key
 * serialises concurrent attempts for the same key, old rows for the key are
 * deleted, the rest are counted and, when under the limit, one row is added.
 */
import "server-only";

import { db } from "@/server/db";

export interface WindowResult {
  allowed: boolean;
  /** Attempts in the window after this one (allowed) or without it (refused). */
  count: number;
  /** Milliseconds until an attempt would be allowed again (0 when allowed). */
  retryAfterMs: number;
}

export async function hitWindow(
  key: string,
  limit: number,
  windowMs: number,
  options: { peek?: boolean } = {},
): Promise<WindowResult> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 11))`;
    const rows = await tx.$queryRaw<{ now: Date }[]>`SELECT CURRENT_TIMESTAMP(3) AS now`;
    const now = rows[0]?.now ?? new Date();
    const since = new Date(now.getTime() - windowMs);
    await tx.rateLimitHit.deleteMany({ where: { key, at: { lte: since } } });
    const count = await tx.rateLimitHit.count({ where: { key } });
    if (options.peek) return { allowed: count < limit, count, retryAfterMs: 0 };
    if (count < limit) {
      await tx.rateLimitHit.create({ data: { key, at: now } });
      return { allowed: true, count: count + 1, retryAfterMs: 0 };
    }
    const oldest = await tx.rateLimitHit.findFirst({
      where: { key },
      orderBy: { at: "asc" },
      select: { at: true },
    });
    const retryAfterMs = oldest ? oldest.at.getTime() + windowMs - now.getTime() : windowMs;
    return { allowed: false, count, retryAfterMs: Math.max(1000, retryAfterMs) };
  });
}

/** Deletes rows older than every window (called by the retention job). */
export async function purgeRateLimitHits(olderThanMs: number, now = new Date()): Promise<number> {
  const { count } = await db.rateLimitHit.deleteMany({
    where: { at: { lt: new Date(now.getTime() - olderThanMs) } },
  });
  return count;
}

/** Tests only: forget every attempt. */
export async function clearRateLimitHits(): Promise<void> {
  await db.rateLimitHit.deleteMany({});
}
