/**
 * Sign in with Google, for CUSTOMER accounts only (docs/AUTH.md).
 *
 *  - A Google account is matched by its stable subject id (OAuthIdentity),
 *    never by email alone.
 *  - Google must say the email address is verified.
 *  - Staff accounts (ADMIN, REPRESENTATIVE, PRACTITIONER) never sign in with
 *    Google: they keep email + password (+ two-step verification).
 *  - The first Google sign-in for an existing customer email links Google to
 *    that account. If the account had never confirmed its email, its password
 *    is removed and its sessions revoked, so someone who signed up with
 *    another person's address cannot keep using it.
 *  - A Google identity with no account finishes a short sign-up form first
 *    (name, optional mobile, privacy notice consent).
 */
import "server-only";

import { z } from "zod";

import type { Role } from "@/generated/prisma/enums";
import { env } from "@/lib/env";
import type { GoogleIdentity } from "@/lib/security/oauthFlow";
import { verifyPassword } from "@/lib/security/password";
import { looksLikeSessionToken } from "@/lib/security/sessionCookie";
import { hashToken } from "@/lib/security/tokens";
import { indianMobile } from "@/lib/validation/common";
import { sessionStage } from "@/server/auth/policy";
import { type Actor, GUEST } from "@/server/authz/actor";
import { db, type Tx } from "@/server/db";
import { parseInput } from "@/server/errors";
import { PRIVACY_NOTICE_VERSION } from "@/server/policies";
import type { RequestContext } from "@/server/requestContext";
import { enforceRateLimit, rateLimitKey } from "@/server/security/rateLimit";

import { writeAudit } from "./audit";
import {
  createSessionRow,
  loginPasswordSchema,
  nameSchema,
  type NewSession,
  revokeUserSessions,
} from "./authShared";
import type { ResolvedSession } from "./sessions";

type GoogleRefusal =
  /** Google has not verified the email address. */
  | "UNVERIFIED_EMAIL"
  /** The email belongs to a staff account. */
  | "STAFF"
  /** The account is deactivated or suspended. */
  | "INACTIVE"
  /** The SOMATRIX account is already linked to a different Google account. */
  | "OTHER_GOOGLE_ACCOUNT";

export type GoogleSignInResult =
  | ({ kind: "session" } & NewSession)
  | { kind: "needsSignup" }
  | { kind: "refused"; reason: GoogleRefusal };

const selfActor = (userId: string, role: Role): Actor => ({
  kind: "user",
  userId,
  role,
  mfa: false,
});

async function revokeByToken(tx: Tx, token: string | null | undefined, now: Date): Promise<void> {
  if (!token || !looksLikeSessionToken(token)) return;
  await tx.session.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: now },
  });
}

async function refuse(
  reason: GoogleRefusal,
  userId: string | null,
  ctx: RequestContext,
): Promise<GoogleSignInResult> {
  await writeAudit(db, GUEST, {
    action: "login.failure",
    targetType: "User",
    targetId: userId,
    metadata: { method: "GOOGLE", reason },
    ...ctx,
  });
  return { kind: "refused", reason };
}

/** Starts a session for a user who has just proved who they are with Google. */
async function startSession(
  tx: Tx,
  user: { id: string; role: Role; totpEnabledAt: Date | null },
  ctx: RequestContext,
  opts: { now: Date; previousToken?: string | null; linked: boolean },
): Promise<GoogleSignInResult> {
  // A customer who turned on two-step verification still has to pass it.
  const stage = sessionStage({
    role: user.role,
    totpEnabled: user.totpEnabledAt !== null,
    mfaPassed: false,
  });
  await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: opts.now } });
  await revokeByToken(tx, opts.previousToken, opts.now);
  const session = await createSessionRow(tx, {
    userId: user.id,
    role: user.role,
    stage,
    mfaPassed: false,
    now: opts.now,
  });
  await writeAudit(tx, selfActor(user.id, user.role), {
    action: stage === "ACTIVE" ? "login.success" : "login.password_ok",
    targetType: "User",
    targetId: user.id,
    metadata: { stage, method: "GOOGLE", linked: opts.linked },
    ...ctx,
  });
  return { kind: "session", ...session };
}

/** Called with the identity Google returned, after the state and nonce checks. */
export async function signInWithGoogle(
  identity: GoogleIdentity,
  ctx: RequestContext,
  opts: { now?: Date; previousToken?: string | null } = {},
): Promise<GoogleSignInResult> {
  const now = opts.now ?? new Date();
  await enforceRateLimit("googleSignIn", ctx.ipHash);
  if (!identity.emailVerified) return refuse("UNVERIFIED_EMAIL", null, ctx);

  const userSelect = {
    id: true,
    role: true,
    status: true,
    totpEnabledAt: true,
    emailVerifiedAt: true,
  } as const;

  const linked = await db.oAuthIdentity.findUnique({
    where: { provider_subject: { provider: "GOOGLE", subject: identity.subject } },
    select: { id: true, user: { select: userSelect } },
  });
  if (linked) {
    const u = linked.user;
    if (u.role !== "CUSTOMER") return refuse("STAFF", u.id, ctx);
    if (u.status !== "ACTIVE") return refuse("INACTIVE", u.id, ctx);
    return db.$transaction(async (tx) => {
      await tx.oAuthIdentity.update({ where: { id: linked.id }, data: { lastUsedAt: now } });
      return startSession(tx, u, ctx, { now, previousToken: opts.previousToken, linked: false });
    });
  }

  const user = await db.user.findUnique({
    // Stored emails are always lowercase (CHECK constraint).
    where: { email: identity.email.trim().toLowerCase() },
    select: { ...userSelect, oauthIdentities: { select: { provider: true } } },
  });
  if (!user) return { kind: "needsSignup" };
  if (user.role !== "CUSTOMER") return refuse("STAFF", user.id, ctx);
  if (user.status !== "ACTIVE") return refuse("INACTIVE", user.id, ctx);
  if (user.oauthIdentities.some((i) => i.provider === "GOOGLE")) {
    return refuse("OTHER_GOOGLE_ACCOUNT", user.id, ctx);
  }

  return db.$transaction(async (tx) => {
    const unconfirmed = user.emailVerifiedAt === null;
    await tx.oAuthIdentity.create({
      data: { userId: user.id, provider: "GOOGLE", subject: identity.subject, lastUsedAt: now },
    });
    if (unconfirmed) {
      // Google has proved who owns this address; whoever set the password had not.
      await tx.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: now, passwordHash: null, passwordChangedAt: now },
      });
      await tx.emailVerificationToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
      await revokeUserSessions(tx, user.id, now);
    }
    await writeAudit(tx, selfActor(user.id, user.role), {
      action: "oauth.linked",
      targetType: "User",
      targetId: user.id,
      metadata: { provider: "GOOGLE", passwordRemoved: unconfirmed },
      ...ctx,
    });
    return startSession(tx, user, ctx, { now, previousToken: opts.previousToken, linked: true });
  });
}

/** The finish-sign-up form. An empty mobile field means "not given". */
const googleSignupSchema = z.strictObject({
  name: nameSchema,
  mobile: z.union([z.literal("").transform(() => null), indianMobile]),
  privacyConsent: z.literal("yes", { error: "Please confirm you have read the privacy notice." }),
});

/**
 * Creates a CUSTOMER account for a verified Google identity (role fixed
 * here, never from input). Returns null when the identity or email has been
 * used meanwhile (the person should start again from the sign-in page).
 */
export async function completeGoogleSignup(
  pending: { subject: string; email: string },
  input: unknown,
  ctx: RequestContext,
  opts: { now?: Date; previousToken?: string | null } = {},
): Promise<NewSession | null> {
  const now = opts.now ?? new Date();
  await enforceRateLimit("signup", ctx.ipHash);
  const data = parseInput(googleSignupSchema, input);
  pending = { subject: pending.subject, email: pending.email.trim().toLowerCase() };
  const taken = await db.user.findFirst({
    where: {
      OR: [
        { email: pending.email },
        { oauthIdentities: { some: { provider: "GOOGLE", subject: pending.subject } } },
      ],
    },
    select: { id: true },
  });
  if (taken) return null;
  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: pending.email,
          name: data.name,
          mobileE164: data.mobile,
          passwordHash: null,
          role: "CUSTOMER",
          status: "ACTIVE",
          emailVerifiedAt: now,
          lastLoginAt: now,
        },
        select: { id: true },
      });
      await tx.oAuthIdentity.create({
        data: { userId: user.id, provider: "GOOGLE", subject: pending.subject, lastUsedAt: now },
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
      const actor = selfActor(user.id, "CUSTOMER");
      await writeAudit(tx, actor, {
        action: "account.signup",
        targetType: "User",
        targetId: user.id,
        metadata: { method: "GOOGLE" },
        ...ctx,
      });
      await revokeByToken(tx, opts.previousToken, now);
      const session = await createSessionRow(tx, {
        userId: user.id,
        role: "CUSTOMER",
        stage: "ACTIVE",
        mfaPassed: false,
        now,
      });
      await writeAudit(tx, actor, {
        action: "login.success",
        targetType: "User",
        targetId: user.id,
        metadata: { stage: "ACTIVE", method: "GOOGLE", linked: true },
        ...ctx,
      });
      return session;
    });
  } catch (err) {
    // Two tabs finishing at once: the unique constraints decide, the loser starts again.
    if ((err as { code?: string }).code === "P2002") return null;
    throw err;
  }
}

/** What the Security page shows about how this account signs in. */
export async function signInMethods(
  session: ResolvedSession,
): Promise<{ hasPassword: boolean; googleLinked: boolean }> {
  const u = await db.user.findUnique({
    where: { id: session.userId },
    select: { passwordHash: true, oauthIdentities: { select: { provider: true } } },
  });
  return {
    hasPassword: Boolean(u?.passwordHash),
    googleLinked: Boolean(u?.oauthIdentities.some((i) => i.provider === "GOOGLE")),
  };
}

/**
 * Disconnects Google from the signed-in customer's own account. Needs the
 * current password, so the account can still be signed in to afterwards and
 * a borrowed session alone cannot do it.
 */
export async function unlinkGoogle(
  session: ResolvedSession,
  input: unknown,
  ctx: RequestContext,
): Promise<"ok" | "wrongPassword" | "notLinked"> {
  const data = parseInput(z.strictObject({ currentPassword: loginPasswordSchema }), input);
  if (session.role !== "CUSTOMER" || session.stage !== "ACTIVE") return "notLinked";
  await enforceRateLimit("passwordChange", rateLimitKey("user", session.userId));
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { passwordHash: true },
  });
  if (!user?.passwordHash) return "wrongPassword";
  if (!(await verifyPassword(user.passwordHash, data.currentPassword, env.PASSWORD_PEPPER))) {
    return "wrongPassword";
  }
  return db.$transaction(async (tx) => {
    const res = await tx.oAuthIdentity.deleteMany({
      where: { userId: session.userId, provider: "GOOGLE" },
    });
    if (res.count === 0) return "notLinked" as const;
    await writeAudit(tx, selfActor(session.userId, session.role), {
      action: "oauth.unlinked",
      targetType: "User",
      targetId: session.userId,
      metadata: { provider: "GOOGLE" },
      ...ctx,
    });
    return "ok" as const;
  });
}
