/**
 * Two-factor authentication (Part 3): TOTP via otplib plus 10 single-use
 * recovery codes. Required for ADMIN and REPRESENTATIVE (enrolled before
 * first use), optional for PRACTITIONER.
 *
 * TOTP secrets are encrypted at rest (AES-256-GCM, bound to the user id).
 * Each accepted code's time step is stored, so a code cannot be replayed.
 * Wrong codes count towards the same progressive lockout as wrong passwords.
 */
import "server-only";

import { z } from "zod";

import type { Role } from "@/generated/prisma/enums";
import { env } from "@/lib/env";
import { fieldCipher } from "@/lib/security/fieldCipher";
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normaliseRecoveryCode,
} from "@/lib/security/recoveryCodes";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/security/totp";
import { MFA_ALLOWED_ROLES, MFA_REQUIRED_ROLES } from "@/server/auth/policy";
import type { Actor } from "@/server/authz/actor";
import { db, type Tx } from "@/server/db";
import type { RequestContext } from "@/server/requestContext";
import { enforceRateLimit } from "@/server/security/rateLimit";

import { writeAudit } from "./audit";
import type { NewSession } from "./authShared";
import { recordAuthFailure, type ResolvedSession, rotateSession } from "./sessions";

const secretContext = (userId: string) => `User.totpSecret:${userId}`;

export const codeSchema = z.strictObject({ code: z.string().trim().min(1).max(40) });

/** A fresh TOTP code was missing or wrong for a sensitive action. */
export class FreshTotpError extends Error {
  readonly code = "FRESH_TOTP";
  constructor() {
    super("Enter the current 6-digit code from your authenticator app.");
    this.name = "FreshTotpError";
  }
}

function actorFor(s: { userId: string; role: Role }, mfa: boolean): Actor {
  return { kind: "user", userId: s.userId, role: s.role, mfa };
}

async function storeRecoveryCodes(tx: Tx, userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({
    data: codes.map((c) => ({
      userId,
      codeHash: hashRecoveryCode(normaliseRecoveryCode(c)!, env.SESSION_SECRET),
    })),
  });
  return codes;
}

/** Records the accepted time step; false if another request used it first. */
async function claimTimeStep(tx: Tx, userId: string, step: number): Promise<boolean> {
  const res = await tx.user.updateMany({
    where: {
      id: userId,
      OR: [{ totpLastUsedStep: null }, { totpLastUsedStep: { lt: step } }],
    },
    data: { totpLastUsedStep: step },
  });
  return res.count === 1;
}

// ------------------------------------------------------------------ enrolment

export interface EnrolmentDetails {
  /** Base32 secret, shown so it can be typed in by hand. */
  secret: string;
  /** otpauth:// URI for the QR code. */
  uri: string;
}

/**
 * Returns the pending secret to enrol, creating one if needed. Only for
 * roles that may use 2FA and only while 2FA is not yet on.
 */
export async function getOrCreatePendingEnrolment(
  session: ResolvedSession,
): Promise<EnrolmentDetails | null> {
  if (!MFA_ALLOWED_ROLES.includes(session.role)) return null;
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { email: true, totpSecretEnc: true, totpEnabledAt: true },
  });
  if (!user || user.totpEnabledAt) return null;
  let secret: string;
  if (user.totpSecretEnc) {
    secret = fieldCipher.decrypt(user.totpSecretEnc, secretContext(session.userId));
  } else {
    secret = generateTotpSecret();
    const res = await db.user.updateMany({
      where: { id: session.userId, totpSecretEnc: null, totpEnabledAt: null },
      data: { totpSecretEnc: fieldCipher.encrypt(secret, secretContext(session.userId)) },
    });
    if (res.count !== 1) return getOrCreatePendingEnrolment(session);
  }
  return { secret, uri: totpUri(secret, user.email, env.NEXT_PUBLIC_SITE_NAME) };
}

/**
 * Confirms enrolment with a code from the app. Turns 2FA on, creates
 * recovery codes (returned once, never again) and replaces the session with
 * a fully signed-in one.
 */
export async function confirmEnrolment(
  session: ResolvedSession,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ ok: false } | { ok: true; recoveryCodes: string[]; session: NewSession }> {
  if (!MFA_ALLOWED_ROLES.includes(session.role) || session.totpEnabled) return { ok: false };
  await enforceRateLimit("mfa", ctx.ipHash);
  const parsed = codeSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { totpSecretEnc: true, totpEnabledAt: true },
  });
  if (!user?.totpSecretEnc || user.totpEnabledAt) return { ok: false };
  const secret = fieldCipher.decrypt(user.totpSecretEnc, secretContext(session.userId));
  const step = await verifyTotp(secret, parsed.data.code, { now });
  if (step === null) return { ok: false };

  return db.$transaction(async (tx) => {
    const res = await tx.user.updateMany({
      where: { id: session.userId, totpEnabledAt: null },
      data: { totpEnabledAt: now, totpLastUsedStep: step },
    });
    if (res.count !== 1) return { ok: false as const };
    const recoveryCodes = await storeRecoveryCodes(tx, session.userId);
    const next = await rotateSession(tx, session, { stage: "ACTIVE", mfaPassed: true }, now);
    await writeAudit(tx, actorFor(session, true), {
      action: "mfa.enable",
      targetType: "User",
      targetId: session.userId,
      ...ctx,
    });
    return { ok: true as const, recoveryCodes, session: next };
  });
}

// ------------------------------------------------------------------ sign-in challenge

/**
 * Second step of sign-in: a TOTP code or one recovery code. On success the
 * session is replaced by a fully signed-in one.
 */
export async function verifyMfaChallenge(
  session: ResolvedSession,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ ok: false } | { ok: true; session: NewSession; usedRecoveryCode: boolean }> {
  if (session.stage !== "MFA_CHALLENGE") return { ok: false };
  await enforceRateLimit("mfa", ctx.ipHash);
  const parsed = codeSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { totpSecretEnc: true, totpEnabledAt: true, totpLastUsedStep: true, lockedUntil: true },
  });
  if (!user?.totpSecretEnc || !user.totpEnabledAt) return { ok: false };
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) return { ok: false };

  const secret = fieldCipher.decrypt(user.totpSecretEnc, secretContext(session.userId));
  const step = await verifyTotp(secret, parsed.data.code, {
    afterTimeStep: user.totpLastUsedStep,
    now,
  });

  const result = await db.$transaction(async (tx) => {
    let method: "TOTP" | "RECOVERY_CODE" | null = null;
    if (step !== null) {
      if (await claimTimeStep(tx, session.userId, step)) method = "TOTP";
    } else {
      const normalised = normaliseRecoveryCode(parsed.data.code);
      if (normalised) {
        const res = await tx.recoveryCode.updateMany({
          where: {
            userId: session.userId,
            usedAt: null,
            codeHash: hashRecoveryCode(normalised, env.SESSION_SECRET),
          },
          data: { usedAt: now },
        });
        if (res.count === 1) method = "RECOVERY_CODE";
      }
    }
    if (!method) return null;
    await tx.user.update({
      where: { id: session.userId },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
    const next = await rotateSession(tx, session, { stage: "ACTIVE", mfaPassed: true }, now);
    await writeAudit(tx, actorFor(session, true), {
      action: "login.success",
      targetType: "User",
      targetId: session.userId,
      metadata: { method },
      ...ctx,
    });
    if (method === "RECOVERY_CODE") {
      await writeAudit(tx, actorFor(session, true), {
        action: "mfa.recovery_code_used",
        targetType: "User",
        targetId: session.userId,
        ...ctx,
      });
    }
    return { session: next, usedRecoveryCode: method === "RECOVERY_CODE" };
  });

  if (!result) {
    await recordAuthFailure(session.userId, session.role, "MFA", ctx, now);
    return { ok: false };
  }
  return { ok: true, ...result };
}

// ------------------------------------------------------------------ fresh code for sensitive actions

/**
 * Sensitive admin actions (role change, deactivation, charge waiver,
 * practitioner verification) call this with the code typed into the same
 * form. Throws FreshTotpError when it is missing, wrong or already used.
 */
export async function assertFreshTotp(
  actor: Actor,
  code: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  if (actor.kind !== "user" || typeof code !== "string") throw new FreshTotpError();
  await enforceRateLimit("mfa", ctx.ipHash);
  const user = await db.user.findUnique({
    where: { id: actor.userId },
    select: { totpSecretEnc: true, totpEnabledAt: true, totpLastUsedStep: true },
  });
  if (!user?.totpSecretEnc || !user.totpEnabledAt) throw new FreshTotpError();
  const secret = fieldCipher.decrypt(user.totpSecretEnc, secretContext(actor.userId));
  const step = await verifyTotp(secret, code, { afterTimeStep: user.totpLastUsedStep, now });
  if (step === null || !(await claimTimeStep(db, actor.userId, step))) {
    await recordAuthFailure(actor.userId, actor.role, "MFA", ctx, now);
    throw new FreshTotpError();
  }
}

// ------------------------------------------------------------------ managing 2FA

/** New recovery codes (old ones stop working). Needs a fresh TOTP code. */
export async function regenerateRecoveryCodes(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<string[]> {
  const parsed = codeSchema.safeParse(input);
  if (!parsed.success || actor.kind !== "user") throw new FreshTotpError();
  await assertFreshTotp(actor, parsed.data.code, ctx, now);
  return db.$transaction(async (tx) => {
    const codes = await storeRecoveryCodes(tx, actor.userId);
    await writeAudit(tx, actor, {
      action: "mfa.recovery_codes_regenerated",
      targetType: "User",
      targetId: actor.userId,
      ...ctx,
    });
    return codes;
  });
}

/**
 * Turns 2FA off. Only for roles where it is optional (PRACTITIONER); ADMIN
 * and REPRESENTATIVE can never turn it off. Needs a fresh TOTP code.
 */
export async function disableMfa(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<boolean> {
  if (actor.kind !== "user" || MFA_REQUIRED_ROLES.includes(actor.role)) return false;
  const parsed = codeSchema.safeParse(input);
  if (!parsed.success) throw new FreshTotpError();
  await assertFreshTotp(actor, parsed.data.code, ctx, now);
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: actor.userId },
      data: { totpSecretEnc: null, totpEnabledAt: null, totpLastUsedStep: null },
    });
    await tx.recoveryCode.deleteMany({ where: { userId: actor.userId } });
    await writeAudit(tx, actor, {
      action: "mfa.disable",
      targetType: "User",
      targetId: actor.userId,
      ...ctx,
    });
  });
  return true;
}

/** How many unused recovery codes are left (for the security page). */
export async function countUnusedRecoveryCodes(actor: Actor): Promise<number> {
  if (actor.kind !== "user") return 0;
  return db.recoveryCode.count({ where: { userId: actor.userId, usedAt: null } });
}
