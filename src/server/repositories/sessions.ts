/**
 * Login, sessions and logout (Part 3).
 *
 *  - Login gives the same answer for a wrong email, a wrong password, a
 *    deactivated account and a locked account, and spends the same argon2
 *    time when there is no account, so nothing reveals whether an email exists.
 *  - Failed logins count towards a progressive lockout (src/server/auth/policy.ts).
 *  - Sessions live in the database. The cookie holds a random 256-bit token;
 *    only its SHA-256 hash is stored. Each session has an idle and an absolute
 *    timeout that depend on the role it was issued for.
 *  - A new session is created (and any previous one revoked) on login, after
 *    two-factor authentication and after a password change. Role changes and
 *    deactivation revoke all of the user's sessions.
 */
import "server-only";

import { z } from "zod";

import type { Role } from "@/generated/prisma/enums";
import { env } from "@/lib/env";
import { verifyAgainstDummy, verifyPassword } from "@/lib/security/password";
import { looksLikeSessionToken } from "@/lib/security/sessionCookie";
import { hashToken } from "@/lib/security/tokens";
import {
  lockoutDurationMs,
  SESSION_TOUCH_INTERVAL_MS,
  type SessionStage,
  sessionStage,
  touchedIdleExpiry,
} from "@/server/auth/policy";
import { type Actor, GUEST } from "@/server/authz/actor";
import { db, type Tx } from "@/server/db";
import type { RequestContext } from "@/server/requestContext";
import { verifyBotCheck } from "@/lib/providers/botCheck";
import {
  enforceRateLimit,
  rateLimit,
  rateLimitCount,
  rateLimitKey,
} from "@/server/security/rateLimit";
import { LOGIN_BOT_CHECK_AFTER } from "@/server/security/rateLimitConfig";

import { writeAudit } from "./audit";
import {
  createSessionRow,
  emailSchema,
  loginPasswordSchema,
  type NewSession,
  revokeUserSessions,
} from "./authShared";

export interface ResolvedSession {
  sessionId: string;
  userId: string;
  role: Role;
  stage: SessionStage;
  mfaPassed: boolean;
  totpEnabled: boolean;
  name: string;
  email: string;
  expiresAt: Date;
}

/** The user acting on their own account (for audit entries), whatever their session stage. */
function selfActor(userId: string, role: Role): Actor {
  return { kind: "user", userId, role, mfa: false };
}

/**
 * Looks up a session by its cookie token and checks every rule. Returns null
 * for anything invalid, expired, revoked or out of date. With `touch`, pushes
 * the idle timeout forward (at most once a minute).
 */
export async function resolveSession(
  token: unknown,
  opts: { now?: Date; touch?: boolean } = {},
): Promise<ResolvedSession | null> {
  if (typeof token !== "string" || !looksLikeSessionToken(token)) return null;
  const now = opts.now ?? new Date();
  const s = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: {
        select: {
          id: true,
          role: true,
          status: true,
          name: true,
          email: true,
          passwordChangedAt: true,
          totpEnabledAt: true,
        },
      },
    },
  });
  if (!s || s.revokedAt) return null;
  const t = now.getTime();
  if (t >= s.expiresAt.getTime() || t >= s.idleExpiresAt.getTime()) return null;
  const u = s.user;
  if (u.status !== "ACTIVE") return null;
  if (u.role !== s.role) {
    // Role changed since the session was issued: it is no longer valid.
    await db.session.updateMany({ where: { id: s.id, revokedAt: null }, data: { revokedAt: now } });
    return null;
  }
  if (u.passwordChangedAt && s.createdAt.getTime() < u.passwordChangedAt.getTime()) return null;

  const stage = sessionStage({
    role: s.role,
    totpEnabled: u.totpEnabledAt !== null,
    mfaPassed: s.mfaPassedAt !== null,
  });

  if (opts.touch && stage === "ACTIVE" && t - s.lastUsedAt.getTime() >= SESSION_TOUCH_INTERVAL_MS) {
    await db.session.updateMany({
      where: { id: s.id, revokedAt: null },
      data: { lastUsedAt: now, idleExpiresAt: touchedIdleExpiry(s.role, now, s.expiresAt) },
    });
  }

  return {
    sessionId: s.id,
    userId: u.id,
    role: s.role,
    stage,
    mfaPassed: s.mfaPassedAt !== null,
    totpEnabled: u.totpEnabledAt !== null,
    name: u.name,
    email: u.email,
    expiresAt: s.expiresAt,
  };
}

/** The Actor for a fully signed-in session; GUEST for anything else. */
export function actorFromSession(s: ResolvedSession | null): Actor {
  if (!s || s.stage !== "ACTIVE") return GUEST;
  return { kind: "user", userId: s.userId, role: s.role, mfa: s.mfaPassed };
}

export const loginSchema = z.strictObject({ email: emailSchema, password: loginPasswordSchema });

export type LoginResult = { ok: false; botCheck?: boolean } | ({ ok: true } & NewSession);

/** Counts a failed attempt (password or 2FA) and locks the account progressively. */
export async function recordAuthFailure(
  userId: string,
  role: Role,
  reason: "PASSWORD" | "MFA",
  ctx: RequestContext,
  now: Date,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id: userId },
      data: { failedLoginCount: { increment: 1 } },
      select: { failedLoginCount: true },
    });
    const lockMs = lockoutDurationMs(u.failedLoginCount);
    const actor = selfActor(userId, role);
    await writeAudit(tx, actor, {
      action: reason === "MFA" ? "mfa.challenge_failure" : "login.failure",
      targetType: "User",
      targetId: userId,
      metadata: { reason: reason === "MFA" ? "WRONG_CODE" : "WRONG_PASSWORD" },
      ...ctx,
    });
    if (lockMs > 0) {
      await tx.user.update({
        where: { id: userId },
        data: { lockedUntil: new Date(now.getTime() + lockMs) },
      });
      await writeAudit(tx, actor, {
        action: "login.lockout",
        targetType: "User",
        targetId: userId,
        metadata: { failures: u.failedLoginCount, lockSeconds: Math.round(lockMs / 1000) },
        ...ctx,
      });
    }
  });
}

/**
 * Email + password login. `previousToken` is the browser's current session
 * cookie, if any: it is revoked so a session is never carried across a login.
 */
export async function login(
  input: unknown,
  ctx: RequestContext,
  opts: { now?: Date; previousToken?: string | null; botCheckToken?: string } = {},
): Promise<LoginResult> {
  const now = opts.now ?? new Date();
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { email, password } = parsed.data;
  const ipKey = ctx.ipHash ?? "unknown";
  await enforceRateLimit("login", rateLimitKey("login", `${ipKey}|${email}`));

  // Part 11: after repeated failures from this IP, a Turnstile check is required.
  const failures = await rateLimitCount("loginFailure", ipKey);
  if (failures >= LOGIN_BOT_CHECK_AFTER && !(await verifyBotCheck(opts.botCheckToken, "login"))) {
    return { ok: false, botCheck: true };
  }
  const failed = async (): Promise<LoginResult> => {
    await rateLimit("loginFailure", ipKey);
    return { ok: false, botCheck: failures + 1 >= LOGIN_BOT_CHECK_AFTER };
  };

  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      role: true,
      status: true,
      passwordHash: true,
      lockedUntil: true,
      totpEnabledAt: true,
    },
  });

  if (!user || !user.passwordHash || user.status !== "ACTIVE") {
    await verifyAgainstDummy(password, env.PASSWORD_PEPPER);
    await writeAudit(db, GUEST, {
      action: "login.failure",
      targetType: "User",
      targetId: user?.id ?? null,
      metadata: { reason: user ? "INACTIVE" : "UNKNOWN_EMAIL" },
      ...ctx,
    });
    return failed();
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
    await verifyAgainstDummy(password, env.PASSWORD_PEPPER);
    await writeAudit(db, GUEST, {
      action: "login.failure",
      targetType: "User",
      targetId: user.id,
      metadata: { reason: "LOCKED" },
      ...ctx,
    });
    return failed();
  }

  if (!(await verifyPassword(user.passwordHash, password, env.PASSWORD_PEPPER))) {
    await recordAuthFailure(user.id, user.role, "PASSWORD", ctx, now);
    return failed();
  }

  const stage = sessionStage({
    role: user.role,
    totpEnabled: user.totpEnabledAt !== null,
    mfaPassed: false,
  });

  return db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
    });
    if (opts.previousToken) await revokeByToken(tx, opts.previousToken, now);
    // Housekeeping: drop this user's long-dead sessions.
    await tx.session.deleteMany({
      where: { userId: user.id, expiresAt: { lt: new Date(now.getTime() - 24 * 3600 * 1000) } },
    });
    const session = await createSessionRow(tx, {
      userId: user.id,
      role: user.role,
      stage,
      mfaPassed: false,
      now,
    });
    await writeAudit(tx, selfActor(user.id, user.role), {
      action: stage === "ACTIVE" ? "login.success" : "login.password_ok",
      targetType: "User",
      targetId: user.id,
      metadata: { stage },
      ...ctx,
    });
    return { ok: true as const, ...session };
  });
}

async function revokeByToken(tx: Tx, token: string, now: Date): Promise<void> {
  if (!looksLikeSessionToken(token)) return;
  await tx.session.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: now },
  });
}

/** Replaces a session with a new one (new token), e.g. after 2FA. */
export async function rotateSession(
  tx: Tx,
  current: { sessionId: string; userId: string; role: Role },
  next: { stage: SessionStage; mfaPassed: boolean },
  now: Date,
): Promise<NewSession> {
  await tx.session.updateMany({
    where: { id: current.sessionId, revokedAt: null },
    data: { revokedAt: now },
  });
  return createSessionRow(tx, {
    userId: current.userId,
    role: current.role,
    stage: next.stage,
    mfaPassed: next.mfaPassed,
    now,
  });
}

/** Logs out this browser: deletes the session. */
export async function logout(token: unknown, ctx: RequestContext): Promise<void> {
  if (typeof token !== "string" || !looksLikeSessionToken(token)) return;
  const s = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, userId: true, role: true },
  });
  if (!s) return;
  await db.$transaction(async (tx) => {
    await tx.session.delete({ where: { id: s.id } });
    await writeAudit(tx, selfActor(s.userId, s.role), {
      action: "logout",
      targetType: "User",
      targetId: s.userId,
      ...ctx,
    });
  });
}

/** "Log out of all devices": revokes every session of the signed-in user, this one included. */
export async function logoutAllDevices(
  session: ResolvedSession,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<number> {
  return db.$transaction(async (tx) => {
    const count = await revokeUserSessions(tx, session.userId, now);
    await writeAudit(tx, selfActor(session.userId, session.role), {
      action: "session.revoke_all",
      targetType: "User",
      targetId: session.userId,
      metadata: { sessions: count },
      ...ctx,
    });
    return count;
  });
}
