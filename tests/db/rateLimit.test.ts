/**
 * Part 11: every rate limit triggers, in the Postgres store (local
 * development, no Redis) and in Redis (when TEST_REDIS_URL is set, as in
 * CI). Also: the window slides, a Redis outage falls back to Postgres, and
 * the main call sites refuse with RateLimitedError whether or not the
 * account or booking exists.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createRedis } from "@/lib/providers/redis";
import { GUEST } from "@/server/authz/actor";
import { requestPasswordReset, signUpCustomer } from "@/server/repositories/accounts";
import { login } from "@/server/repositories/sessions";
import {
  enforceRateLimit,
  rateLimit,
  RateLimitedError,
  rateLimitKey,
  setRateLimitRedisForTests,
} from "@/server/security/rateLimit";
import {
  LOGIN_BOT_CHECK_AFTER,
  RATE_LIMITS,
  type RateLimitTier,
} from "@/server/security/rateLimitConfig";
import { createBookingRequest, lookUpBookingForTracking } from "@/server/services/bookingService";

import { makeAccount, PASSWORD } from "./authHelpers";
import {
  bookingInput,
  dbAvailable,
  makeCoverage,
  makeService,
  owner,
  ownerQuery,
  resetDb,
} from "./helpers";

const botCheck = vi.hoisted(() => ({ pass: true, calls: 0 }));
vi.mock("@/lib/providers/botCheck", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/providers/botCheck")>();
  const verifyBotCheck = async () => {
    botCheck.calls += 1;
    return botCheck.pass;
  };
  return {
    ...real,
    verifyBotCheck,
    enforceBotCheck: async () => {
      if (!(await verifyBotCheck())) throw new real.BotCheckFailedError();
    },
  };
});

const TIERS = Object.keys(RATE_LIMITS) as RateLimitTier[];
let n = 0;
const freshKey = () => `test-${Date.now()}-${(n += 1)}`;

async function expectTierTriggers(tier: RateLimitTier) {
  const { limit, windowMs } = RATE_LIMITS[tier];
  const key = freshKey();
  for (let i = 0; i < limit; i++) {
    expect((await rateLimit(tier, key)).allowed, `${tier} attempt ${i + 1}`).toBe(true);
  }
  const refused = await rateLimit(tier, key);
  expect(refused.allowed, `${tier} attempt ${limit + 1}`).toBe(false);
  expect(refused.retryAfterSeconds).toBeGreaterThan(0);
  expect(refused.retryAfterSeconds).toBeLessThanOrEqual(Math.ceil(windowMs / 1000));
  // Another key is not affected.
  expect((await rateLimit(tier, freshKey())).allowed).toBe(true);
}

describe.runIf(dbAvailable)("rate limits (Postgres store)", () => {
  beforeEach(async () => {
    await resetDb();
    setRateLimitRedisForTests(null);
    botCheck.pass = true;
    botCheck.calls = 0;
  });

  it.each(TIERS.filter((t) => t !== "loginFailure"))(
    "%s triggers after its limit",
    async (tier) => {
      await expectTierTriggers(tier);
    },
  );

  it("the window slides: old attempts stop counting", async () => {
    const key = freshKey();
    const { limit } = RATE_LIMITS.contactMessage;
    for (let i = 0; i < limit; i++) await rateLimit("contactMessage", key);
    expect((await rateLimit("contactMessage", key)).allowed).toBe(false);
    // Move the oldest attempt to just outside the hour.
    await ownerQuery(
      `UPDATE "RateLimitHit" SET at = at - interval '61 minutes'
       WHERE id = (SELECT min(id) FROM "RateLimitHit" WHERE key = $1)`,
      [`rl:contactMessage:${key}`],
    );
    expect((await rateLimit("contactMessage", key)).allowed).toBe(true);
    expect((await rateLimit("contactMessage", key)).allowed).toBe(false);
  });

  it("keys never hold personal data in clear", async () => {
    await enforceRateLimit("passwordReset", rateLimitKey("email", "asha@example.test"));
    const rows = await ownerQuery<{ key: string }>(`SELECT key FROM "RateLimitHit"`);
    expect(rows[0]!.key).not.toContain("asha");
    expect(rows[0]!.key).toMatch(/^rl:passwordReset:email:[0-9a-f]{32}$/);
  });

  it("falls back to Postgres when Redis is down (never fails open)", async () => {
    setRateLimitRedisForTests(createRedis("redis://127.0.0.1:1", undefined));
    const key = freshKey();
    for (let i = 0; i < RATE_LIMITS.signup.limit; i++) {
      expect((await rateLimit("signup", key)).allowed).toBe(true);
    }
    expect((await rateLimit("signup", key)).allowed).toBe(false);
    expect(await owner.rateLimitHit.count()).toBe(RATE_LIMITS.signup.limit);
  });

  it("login: 5 per IP + email, the same refusal whether or not the account exists", async () => {
    const { email } = await makeAccount("CUSTOMER");
    const ctx = { ipHash: "ip-login", requestId: null };
    for (const target of [email, "nobody@example.test"]) {
      for (let i = 0; i < RATE_LIMITS.login.limit; i++) {
        await login({ email: target, password: "wrong password here" }, ctx);
      }
      await expect(login({ email: target, password: PASSWORD }, ctx)).rejects.toThrow(
        RateLimitedError,
      );
    }
    // A different IP is not rate limited for that address (account lockout may still apply).
    await expect(
      login({ email, password: PASSWORD }, { ipHash: "ip-other", requestId: null }),
    ).resolves.toBeDefined();
  });

  it("login asks for the bot check after repeated failures from one IP", async () => {
    const { email } = await makeAccount("CUSTOMER");
    const ctx = { ipHash: "ip-bot", requestId: null };
    for (let i = 0; i < LOGIN_BOT_CHECK_AFTER - 1; i++) {
      expect(await login({ email, password: "wrong password here" }, ctx)).toEqual({
        ok: false,
        botCheck: false,
      });
    }
    expect(botCheck.calls).toBe(0);
    expect(await login({ email: "x@example.test", password: "wrong one" }, ctx)).toEqual({
      ok: false,
      botCheck: true,
    });
    botCheck.pass = false;
    expect(await login({ email, password: PASSWORD }, ctx)).toEqual({ ok: false, botCheck: true });
    botCheck.pass = true;
    expect((await login({ email, password: PASSWORD }, ctx)).ok).toBe(true);
    expect(botCheck.calls).toBe(2);
  });

  it("signup: 5 per hour per IP, and the bot check is enforced", async () => {
    const ctx = { ipHash: "ip-signup", requestId: null };
    botCheck.pass = false;
    await expect(
      signUpCustomer(
        {
          name: "Asha",
          email: "a@example.test",
          password: PASSWORD,
          mobile: "9876543210",
          privacyConsent: "yes",
        },
        ctx,
      ),
    ).rejects.toThrow("security check");
    botCheck.pass = true;
    for (let i = 1; i < RATE_LIMITS.signup.limit; i++) {
      await signUpCustomer(
        {
          name: "Asha",
          email: `a${i}@example.test`,
          password: PASSWORD,
          mobile: "9876543210",
          privacyConsent: "yes",
        },
        ctx,
      );
    }
    await expect(
      signUpCustomer(
        {
          name: "Asha",
          email: "z@example.test",
          password: PASSWORD,
          mobile: "9876543210",
          privacyConsent: "yes",
        },
        ctx,
      ),
    ).rejects.toThrow(RateLimitedError);
  });

  it("password reset: 3 per hour per email, known or not", async () => {
    const { email } = await makeAccount("CUSTOMER");
    for (const target of [email, "ghost@example.test"]) {
      for (let i = 0; i < 3; i++) {
        await requestPasswordReset({ email: target }, { ipHash: `ip-${i}`, requestId: null });
      }
      await expect(
        requestPasswordReset({ email: target }, { ipHash: "ip-new", requestId: null }),
      ).rejects.toThrow(RateLimitedError);
    }
  });

  it("booking: 3 per day per mobile number, and the bot check is enforced", async () => {
    await makeCoverage("110001");
    const serviceId = (await makeService("physiotherapy-home-visit")).id;
    botCheck.pass = false;
    await expect(
      createBookingRequest(GUEST, bookingInput({ serviceId }), { ipHash: "b0" }),
    ).rejects.toThrow("security check");
    botCheck.pass = true;
    const mobile = "91234 56780";
    for (let i = 0; i < 3; i++) {
      await createBookingRequest(GUEST, bookingInput({ serviceId, contactMobile: mobile }), {
        ipHash: `b${i + 1}`,
      });
    }
    await expect(
      createBookingRequest(GUEST, bookingInput({ serviceId, contactMobile: mobile }), {
        ipHash: "b9",
      }),
    ).rejects.toThrow(RateLimitedError);
  });

  it("tracking lookup: 5 per reference code, existing or not, across IPs", async () => {
    for (const ref of ["SOM-AAAAA-AAAAA", "SOM-BBBBB-BBBBB"]) {
      for (let i = 0; i < RATE_LIMITS.trackLookupReference.limit; i++) {
        expect(await lookUpBookingForTracking(ref, "9876543210", { ipHash: `t${i}` })).toBeNull();
      }
      await expect(
        lookUpBookingForTracking(ref, "9876543210", { ipHash: "t-new" }),
      ).rejects.toThrow(RateLimitedError);
    }
  });
});

const redisUrl = process.env.TEST_REDIS_URL;

describe.runIf(dbAvailable && redisUrl)("rate limits (Redis store)", () => {
  const client = redisUrl ? createRedis(redisUrl, undefined) : null;

  beforeEach(async () => {
    await resetDb();
    setRateLimitRedisForTests(client);
  });
  afterAll(() => setRateLimitRedisForTests(null));

  it.each(TIERS.filter((t) => t !== "loginFailure"))(
    "%s triggers after its limit",
    async (tier) => {
      await expectTierTriggers(tier);
      // Counted in Redis, not in Postgres.
      expect(await owner.rateLimitHit.count()).toBe(0);
    },
  );
});
