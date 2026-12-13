/**
 * Customer accounts and passwords (Part 3): optional customer signup with
 * email verification, password reset by email and password change.
 *
 * None of these reveal whether an email address has an account: signup,
 * verification resend and reset requests always give the same answer.
 * A customer account is never needed to request a visit.
 */
import "server-only";

import { z } from "zod";

import { env } from "@/lib/env";
import { sendEmailSafely } from "@/lib/providers/email";
import { verifyPassword } from "@/lib/security/password";
import { generateToken, hashToken } from "@/lib/security/tokens";
import { indianMobile } from "@/lib/validation/common";
import { accountExistsEmail, passwordResetEmail, verificationEmail } from "@/server/auth/emails";
import { TOKEN_TTL_MS } from "@/server/auth/policy";
import { GUEST } from "@/server/authz/actor";
import { db } from "@/server/db";
import { parseInput, ValidationError } from "@/server/errors";
import { PRIVACY_NOTICE_VERSION } from "@/server/policies";
import type { RequestContext } from "@/server/requestContext";
import { enforceBotCheck } from "@/lib/providers/botCheck";
import { enforceRateLimit, rateLimitKey } from "@/server/security/rateLimit";

import { writeAudit } from "./audit";
import {
  consumeUserToken,
  createSessionRow,
  emailSchema,
  hashNewPassword,
  loginPasswordSchema,
  nameSchema,
  type NewSession,
  revokeUserSessions,
} from "./authShared";
import type { ResolvedSession } from "./sessions";

function passwordError(message: string): ValidationError {
  return new ValidationError(
    new z.ZodError([{ code: "custom", path: ["password"], message, input: undefined }]),
  );
}

// ------------------------------------------------------------------ signup

export const signupSchema = z.strictObject({
  name: nameSchema,
  email: emailSchema,
  password: z.string().max(1024),
  mobile: indianMobile,
  privacyConsent: z.literal("yes", { error: "Please confirm you have read the privacy notice." }),
});

/**
 * Creates a CUSTOMER account (role is fixed here, never taken from input).
 * Always resolves the same way whether or not the email is already used; in
 * that case the owner gets an email instead. Throws ValidationError for bad
 * input (which never depends on whether the email exists).
 */
export async function signUpCustomer(
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
  botCheckToken?: string,
): Promise<{ ok: true }> {
  await enforceRateLimit("signup", ctx.ipHash);
  await enforceBotCheck(botCheckToken, "signup");
  const data = parseInput(signupSchema, input);
  const hashed = await hashNewPassword(data.password, { email: data.email, name: data.name });
  if (!hashed.ok) throw passwordError(hashed.message);

  const existing = await db.user.findUnique({ where: { email: data.email }, select: { id: true } });
  if (existing) {
    await sendEmailSafely(accountExistsEmail(data.email));
    return { ok: true };
  }

  const token = generateToken();
  try {
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email,
          name: data.name,
          mobileE164: data.mobile,
          passwordHash: hashed.hash,
          role: "CUSTOMER",
          status: "ACTIVE",
        },
        select: { id: true },
      });
      await tx.consentRecord.create({
        data: {
          userId: user.id,
          type: "PRIVACY_NOTICE",
          policyVersion: PRIVACY_NOTICE_VERSION,
          source: "FORM",
          acceptedAt: now,
          ipHash: ctx.ipHash,
        },
      });
      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(now.getTime() + TOKEN_TTL_MS.emailVerification),
        },
      });
      await writeAudit(
        tx,
        { kind: "user", userId: user.id, role: "CUSTOMER", mfa: false },
        {
          action: "account.signup",
          targetType: "User",
          targetId: user.id,
          ...ctx,
        },
      );
    });
  } catch (err) {
    // Lost a race with another signup for the same email: same generic answer.
    if ((err as { code?: string }).code === "P2002") return { ok: true };
    throw err;
  }
  await sendEmailSafely(verificationEmail(data.email, data.name, token));
  return { ok: true };
}

// ------------------------------------------------------------------ email verification

/** Marks the email verified. Single use, 24-hour expiry. */
export async function verifyEmail(token: unknown, now: Date = new Date()): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const userId = await consumeUserToken(tx, "emailVerificationToken", token, now);
    if (!userId) return false;
    await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: now } });
    return true;
  });
}

/** Sends a new verification link if the account exists and is unverified. Generic answer. */
export async function resendVerification(
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ ok: true }> {
  await enforceRateLimit("verificationResendIp", ctx.ipHash);
  const parsed = z.strictObject({ email: emailSchema }).safeParse(input);
  if (!parsed.success) return { ok: true };
  await enforceRateLimit("verificationResend", rateLimitKey("email", parsed.data.email));
  const user = await db.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true, name: true, email: true, status: true, emailVerifiedAt: true, role: true },
  });
  if (!user || user.status !== "ACTIVE" || user.emailVerifiedAt || user.role !== "CUSTOMER") {
    return { ok: true };
  }
  const token = generateToken();
  await db.$transaction(async (tx) => {
    // Older links stop working.
    await tx.emailVerificationToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    });
    await tx.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + TOKEN_TTL_MS.emailVerification),
      },
    });
  });
  await sendEmailSafely(verificationEmail(user.email, user.name, token));
  return { ok: true };
}

// ------------------------------------------------------------------ password reset

/**
 * Emails a reset link when an active account with a password exists, or a
 * customer account that signs in with Google (so it can add a password).
 * Generic answer either way.
 */
export async function requestPasswordReset(
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ ok: true }> {
  await enforceRateLimit("passwordResetIp", ctx.ipHash);
  const parsed = z.strictObject({ email: emailSchema }).safeParse(input);
  if (!parsed.success) return { ok: true };
  await enforceRateLimit("passwordReset", rateLimitKey("email", parsed.data.email));
  const user = await db.user.findUnique({
    where: { email: parsed.data.email },
    select: {
      id: true,
      email: true,
      status: true,
      role: true,
      passwordHash: true,
      _count: { select: { oauthIdentities: true } },
    },
  });
  if (!user || user.status !== "ACTIVE") return { ok: true };
  const googleCustomer = user.role === "CUSTOMER" && user._count.oauthIdentities > 0;
  if (!user.passwordHash && !googleCustomer) return { ok: true };
  const token = generateToken();
  await db.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    });
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + TOKEN_TTL_MS.passwordReset),
      },
    });
    await writeAudit(tx, GUEST, {
      action: "password.reset_requested",
      targetType: "User",
      targetId: user.id,
      ...ctx,
    });
  });
  await sendEmailSafely(passwordResetEmail(user.email, token));
  return { ok: true };
}

/**
 * Sets a new password from a reset link. Single use, 30-minute expiry.
 * Revokes every session of the user and clears any lockout.
 * Returns false for an invalid, used or expired link.
 */
export async function resetPassword(
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<boolean> {
  await enforceRateLimit("passwordResetIp", ctx.ipHash);
  const parsed = z
    .strictObject({ token: z.string().max(100), password: z.string().max(1024) })
    .safeParse(input);
  if (!parsed.success) return false;
  // Check the password before spending the token, so a weak choice can be retried.
  const tokenRow = await db.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(parsed.data.token) },
    select: { user: { select: { email: true, name: true } } },
  });
  const hashed = await hashNewPassword(parsed.data.password, tokenRow?.user ?? {});
  if (!hashed.ok) {
    if (!tokenRow) return false;
    throw passwordError(hashed.message);
  }
  return db.$transaction(async (tx) => {
    const userId = await consumeUserToken(tx, "passwordResetToken", parsed.data.token, now);
    if (!userId) return false;
    const user = await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash: hashed.hash,
        passwordChangedAt: now,
        failedLoginCount: 0,
        lockedUntil: null,
      },
      select: { role: true, status: true },
    });
    const revoked = await revokeUserSessions(tx, userId, now);
    await writeAudit(
      tx,
      { kind: "user", userId, role: user.role, mfa: false },
      {
        action: "password.reset",
        targetType: "User",
        targetId: userId,
        metadata: { sessionsRevoked: revoked },
        ...ctx,
      },
    );
    return true;
  });
}

// ------------------------------------------------------------------ password change

/**
 * Signed-in password change. Needs the current password. Revokes every other
 * session and replaces this one, so the caller must set the new cookie.
 */
export async function changePassword(
  session: ResolvedSession,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ ok: false; field: "currentPassword" } | ({ ok: true } & NewSession)> {
  const data = parseInput(
    z.strictObject({ currentPassword: loginPasswordSchema, password: z.string().max(1024) }),
    input,
  );
  // Part 14 (F-02): counted before the current password is checked.
  await enforceRateLimit("passwordChange", rateLimitKey("user", session.userId));
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { passwordHash: true, email: true, name: true },
  });
  if (!user?.passwordHash) return { ok: false, field: "currentPassword" };
  if (!(await verifyPassword(user.passwordHash, data.currentPassword, env.PASSWORD_PEPPER))) {
    return { ok: false, field: "currentPassword" };
  }
  const hashed = await hashNewPassword(data.password, user);
  if (!hashed.ok) throw passwordError(hashed.message);

  return db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: session.userId },
      data: { passwordHash: hashed.hash, passwordChangedAt: now },
    });
    const revoked = await revokeUserSessions(tx, session.userId, now);
    const next = await createSessionRow(tx, {
      userId: session.userId,
      role: session.role,
      stage: session.stage,
      mfaPassed: session.mfaPassed,
      now,
    });
    await writeAudit(
      tx,
      { kind: "user", userId: session.userId, role: session.role, mfa: session.mfaPassed },
      {
        action: "password.change",
        targetType: "User",
        targetId: session.userId,
        metadata: { otherSessionsRevoked: Math.max(0, revoked - 1) },
        ...ctx,
      },
    );
    return { ok: true as const, ...next };
  });
}
