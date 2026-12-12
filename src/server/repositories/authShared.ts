/**
 * Building blocks shared by the auth repositories: schemas, session rows,
 * session revocation and single-use token consumption. Server only.
 */
import "server-only";

import { z } from "zod";

import type { Role } from "@/generated/prisma/enums";
import { env } from "@/lib/env";
import { emailAddress } from "@/lib/validation/common";
import { PERSON_NAME, PERSON_NAME_MESSAGE, requiredPlain } from "@/lib/validation/text";
import { hashPassword } from "@/lib/security/password";
import { checkPassword, PASSWORD_PROBLEM_MESSAGES } from "@/lib/security/passwordPolicy";
import { generateToken, hashToken } from "@/lib/security/tokens";
import { PENDING_MFA_SESSION_MS, sessionExpiries, type SessionStage } from "@/server/auth/policy";
import type { Tx } from "@/server/db";

export const emailSchema = emailAddress;

export const nameSchema = requiredPlain(80, "Your name", {
  min: 2,
  tooShort: "Please enter your name (at least 2 characters).",
  tooLong: "Please keep your name under 80 characters.",
}).pipe(z.string().regex(PERSON_NAME, { error: PERSON_NAME_MESSAGE }));

/** Accept-anything password field for login (the policy is checked when a password is set). */
export const loginPasswordSchema = z.string().min(1, { error: "Enter your password." }).max(1024);

/** A raw 256-bit token as it appears in a link (base64url, 43 characters). */
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Validates a new password against the policy, then hashes it with argon2id + pepper. */
export async function hashNewPassword(
  password: unknown,
  personal: { email?: string | null; name?: string | null },
): Promise<{ ok: true; hash: string } | { ok: false; message: string }> {
  if (typeof password !== "string")
    return { ok: false, message: PASSWORD_PROBLEM_MESSAGES.TOO_SHORT };
  const problem = checkPassword(password, personal);
  if (problem) return { ok: false, message: PASSWORD_PROBLEM_MESSAGES[problem] };
  return { ok: true, hash: await hashPassword(password, env.PASSWORD_PEPPER) };
}

export interface NewSession {
  token: string;
  role: Role;
  sessionId: string;
  expiresAt: Date;
  stage: SessionStage;
}

/**
 * Creates a session row. Only the token's hash is stored. A session that
 * still needs 2FA is short-lived.
 */
export async function createSessionRow(
  tx: Tx,
  opts: { userId: string; role: Role; stage: SessionStage; mfaPassed: boolean; now: Date },
): Promise<NewSession> {
  const token = generateToken();
  let { expiresAt, idleExpiresAt } = sessionExpiries(opts.role, opts.now);
  if (opts.stage !== "ACTIVE") {
    const pending = new Date(opts.now.getTime() + PENDING_MFA_SESSION_MS);
    if (pending < expiresAt) expiresAt = pending;
    if (pending < idleExpiresAt) idleExpiresAt = pending;
  }
  const row = await tx.session.create({
    data: {
      userId: opts.userId,
      tokenHash: hashToken(token),
      role: opts.role,
      expiresAt,
      idleExpiresAt,
      lastUsedAt: opts.now,
      createdAt: opts.now,
      mfaPassedAt: opts.mfaPassed ? opts.now : null,
    },
    select: { id: true },
  });
  return { token, role: opts.role, sessionId: row.id, expiresAt, stage: opts.stage };
}

/** Revokes every live session of a user, optionally keeping one. Returns how many. */
export async function revokeUserSessions(
  tx: Tx,
  userId: string,
  now: Date,
  exceptSessionId?: string,
): Promise<number> {
  const res = await tx.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: now },
  });
  return res.count;
}

type TokenTable = "passwordResetToken" | "emailVerificationToken";

/**
 * Consumes a single-use token: valid only if it exists, is unexpired and
 * unused. The conditional update makes a second use fail even under a race.
 * Returns the user id, or null.
 */
export async function consumeUserToken(
  tx: Tx,
  table: TokenTable,
  rawToken: unknown,
  now: Date,
): Promise<string | null> {
  const parsed = tokenSchema.safeParse(rawToken);
  if (!parsed.success) return null;
  const tokenHash = hashToken(parsed.data);
  const delegate = tx[table] as unknown as {
    findUnique(args: { where: { tokenHash: string } }): Promise<{
      id: string;
      userId: string;
      usedAt: Date | null;
      expiresAt: Date;
    } | null>;
    updateMany(args: {
      where: { id: string; usedAt: null };
      data: { usedAt: Date };
    }): Promise<{ count: number }>;
  };
  const row = await delegate.findUnique({ where: { tokenHash } });
  if (!row || row.usedAt || row.expiresAt.getTime() <= now.getTime()) return null;
  const res = await delegate.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: now },
  });
  return res.count === 1 ? row.userId : null;
}
