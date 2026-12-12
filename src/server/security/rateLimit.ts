/**
 * Rate limiting (Part 11). Sliding windows, limits in ./rateLimitConfig.ts.
 *
 * Store: Redis when RATE_LIMIT_REDIS_URL is set (required in staging and
 * production), otherwise a Postgres table (local development, so the app runs
 * on a laptop without Redis). If Redis cannot be reached, the attempt is
 * counted in Postgres instead: limits keep working, never fail open.
 *
 * Keys never hold personal data in clear: pass an IP hash, or use
 * `rateLimitKey()` to hash an email address, mobile number or reference.
 * Limits are counted before any lookup, so a refusal never tells the caller
 * whether an account or booking exists.
 */
import "server-only";

import { createHmac, randomBytes } from "node:crypto";

import { env } from "@/lib/env";
import { createRedis, type RedisCommander, type RedisReply } from "@/lib/providers/redis";
import { hitWindow, type WindowResult } from "@/server/repositories/rateLimitStore";

import { RATE_LIMITS, type RateLimitTier } from "./rateLimitConfig";

export type { RateLimitTier } from "./rateLimitConfig";

export class RateLimitedError extends Error {
  readonly code = "RATE_LIMITED";
  /** Whole seconds until the caller may try again (for Retry-After). */
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds = 60) {
    super(RateLimitedError.messageFor(retryAfterSeconds));
    this.name = "RateLimitedError";
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }

  static messageFor(seconds: number): string {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    const wait =
      minutes >= 120
        ? `about ${Math.round(minutes / 60)} hours`
        : minutes === 1
          ? "a minute"
          : `${minutes} minutes`;
    return `Too many attempts. Please wait ${wait} and try again.`;
  }
}

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until allowed again; 0 when allowed. */
  retryAfterSeconds: number;
}

/** Hashes an identifier (for example an email address) for use as a key. */
export function rateLimitKey(kind: string, value: string): string {
  return `${kind}:${createHmac("sha256", env.SESSION_SECRET).update(value).digest("hex").slice(0, 32)}`;
}

/**
 * Sliding-window log in a sorted set, atomic in one script. Uses the Redis
 * server clock so several app servers agree. Returns
 * {allowed (1/0), count, retryAfterMs}. ARGV[4] = "1" only counts (peek).
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if ARGV[4] == '1' then
  return {count < limit and 1 or 0, count, 0}
end
if count < limit then
  redis.call('ZADD', key, now, now .. ':' .. ARGV[3])
  redis.call('PEXPIRE', key, window)
  return {1, count + 1, 0}
end
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local retry = window
if oldest[2] then retry = tonumber(oldest[2]) + window - now end
return {0, count, retry}
`;

let redis: RedisCommander | null | undefined;
function redisClient(): RedisCommander | null {
  if (redis === undefined) {
    redis = env.RATE_LIMIT_REDIS_URL
      ? createRedis(env.RATE_LIMIT_REDIS_URL, env.RATE_LIMIT_REDIS_TOKEN)
      : null;
  }
  return redis;
}

let lastRedisWarning = 0;
function warnRedisDown(err: unknown) {
  // At most once a minute; the error name only (never the URL or token).
  if (Date.now() - lastRedisWarning < 60_000) return;
  lastRedisWarning = Date.now();
  console.warn(
    `[rate-limit] Redis unavailable (${err instanceof Error ? err.name : "unknown"}); counting in Postgres`,
  );
}

function fromRedis(reply: RedisReply): WindowResult {
  if (!Array.isArray(reply) || reply.length !== 3) throw new Error("Unexpected rate-limit reply");
  const [allowed, count, retry] = reply.map(Number);
  return { allowed: allowed === 1, count: count ?? 0, retryAfterMs: retry ?? 0 };
}

async function hit(tier: RateLimitTier, key: string, peek: boolean): Promise<WindowResult> {
  const rule = RATE_LIMITS[tier];
  const storeKey = `rl:${tier}:${key}`.slice(0, 160);
  const client = redisClient();
  if (client) {
    try {
      const reply = await client.command([
        "EVAL",
        SLIDING_WINDOW_LUA,
        1,
        storeKey,
        rule.limit,
        rule.windowMs,
        randomBytes(8).toString("hex"),
        peek ? "1" : "0",
      ]);
      return fromRedis(reply);
    } catch (err) {
      warnRedisDown(err);
    }
  }
  return hitWindow(storeKey, rule.limit, rule.windowMs, { peek });
}

/** Checks and counts one attempt. */
export async function rateLimit(tier: RateLimitTier, key: string): Promise<RateLimitResult> {
  const result = await hit(tier, key, false);
  return {
    allowed: result.allowed,
    retryAfterSeconds: result.allowed ? 0 : Math.max(1, Math.ceil(result.retryAfterMs / 1000)),
  };
}

/** How many attempts are in the tier's current window, without counting one. */
export async function rateLimitCount(tier: RateLimitTier, key: string): Promise<number> {
  return (await hit(tier, key, true)).count;
}

/** Throws RateLimitedError when the attempt is not allowed. */
export async function enforceRateLimit(tier: RateLimitTier, key: string | null): Promise<void> {
  const result = await rateLimit(tier, key ?? "unknown");
  if (!result.allowed) throw new RateLimitedError(result.retryAfterSeconds);
}

/** Tests only: use this store instead of the configured one (null = Postgres). */
export function setRateLimitRedisForTests(client: RedisCommander | null): void {
  redis = client;
}
