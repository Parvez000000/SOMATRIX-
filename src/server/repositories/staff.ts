/**
 * Staff accounts (Part 3). There is no public staff or admin registration:
 * ADMIN, REPRESENTATIVE and PRACTITIONER accounts exist only through an
 * invitation sent by an ADMIN (the first ADMIN comes from scripts/create-admin.ts).
 *
 *  - Invitation links are single use and expire after 48 hours; only a hash
 *    of the token is stored. The role is stored on the invitation; the
 *    invitee never chooses it.
 *  - Only ADMIN may invite, change roles or deactivate, each with a fresh
 *    TOTP code for role changes and deactivation, and each audit-logged.
 *  - The last active ADMIN can never be demoted or deactivated. The check
 *    runs in a SERIALIZABLE transaction so two admins cannot race past it.
 *  - A role change or deactivation revokes all of that user's sessions.
 */
import "server-only";

import { z } from "zod";

import { Prisma } from "@/generated/prisma/client";
import type { Role, UserStatus } from "@/generated/prisma/enums";
import { sendEmailSafely } from "@/lib/providers/email";
import { generateToken, hashToken } from "@/lib/security/tokens";
import { invitationEmail } from "@/server/auth/emails";
import { addDays, istWallClockToUtc } from "@/lib/utils/time";
import { TOKEN_TTL_MS } from "@/server/auth/policy";
import { type Actor, GUEST } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { db } from "@/server/db";
import { NotFoundError, parseInput, ValidationError } from "@/server/errors";
import type { RequestContext } from "@/server/requestContext";
import { enforceRateLimit } from "@/server/security/rateLimit";

import { writeAudit } from "./audit";
import {
  emailSchema,
  hashNewPassword,
  nameSchema,
  revokeUserSessions,
  tokenSchema,
} from "./authShared";
import { assertFreshTotp } from "./mfa";

export const STAFF_ROLE_VALUES = ["ADMIN", "REPRESENTATIVE", "PRACTITIONER"] as const;
export type StaffRole = (typeof STAFF_ROLE_VALUES)[number];
const staffRole = z.enum(STAFF_ROLE_VALUES, { error: "Choose a staff role." });

export class LastAdminError extends Error {
  readonly code = "LAST_ADMIN";
  constructor() {
    super(
      "This is the last active administrator. Invite and activate another administrator first.",
    );
    this.name = "LastAdminError";
  }
}

function fieldError(path: string, message: string): ValidationError {
  return new ValidationError(
    new z.ZodError([{ code: "custom", path: [path], message, input: undefined }]),
  );
}

// ------------------------------------------------------------------ invitations

export const inviteSchema = z.strictObject({
  email: emailSchema,
  name: nameSchema,
  role: staffRole,
});

/**
 * ADMIN only, with a fresh 2FA code (Part 7). Creates (or refreshes) an
 * INVITED account and emails a single-use link. Earlier unused links for the
 * same email stop working.
 */
export async function inviteStaff(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ invitationId: string }> {
  authorize(actor, "user.invite", SYSTEM);
  const { totpCode, ...data } = parseInput(
    inviteSchema.extend({ totpCode: z.string().max(20) }),
    input,
  );
  await assertFreshTotp(actor, totpCode, ctx, now);
  const token = generateToken();

  const invitationId = await db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({
      where: { email: data.email },
      select: { id: true, status: true },
    });
    if (existing && existing.status !== "INVITED") {
      throw fieldError("email", "This email already has an account.");
    }
    if (existing) {
      await tx.user.update({
        where: { id: existing.id },
        data: { name: data.name, role: data.role },
      });
    } else {
      await tx.user.create({
        data: { email: data.email, name: data.name, role: data.role, status: "INVITED" },
      });
    }
    await tx.invitationToken.updateMany({
      where: { email: data.email, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    const inv = await tx.invitationToken.create({
      data: {
        email: data.email,
        role: data.role,
        invitedById: actor.userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + TOKEN_TTL_MS.invitation),
      },
      select: { id: true },
    });
    await writeAudit(tx, actor, {
      action: "invitation.create",
      targetType: "InvitationToken",
      targetId: inv.id,
      metadata: { role: data.role },
      ...ctx,
    });
    return inv.id;
  });

  await sendEmailSafely(invitationEmail(data.email, data.name, data.role, token));
  return { invitationId };
}

export interface InvitationPreviewDTO {
  name: string;
  email: string;
  role: StaffRole;
}

/** For the accept page: who the link is for, or null if invalid, used, revoked or expired. */
export async function previewInvitation(
  token: unknown,
  now: Date = new Date(),
): Promise<InvitationPreviewDTO | null> {
  const parsed = tokenSchema.safeParse(token);
  if (!parsed.success) return null;
  const inv = await db.invitationToken.findUnique({ where: { tokenHash: hashToken(parsed.data) } });
  if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt.getTime() <= now.getTime()) return null;
  const user = await db.user.findUnique({
    where: { email: inv.email },
    select: { name: true, status: true },
  });
  if (!user || user.status !== "INVITED") return null;
  return { name: user.name, email: inv.email, role: inv.role as StaffRole };
}

/**
 * The invitee sets a password. Single use. The role comes from the
 * invitation, never from the request. ADMIN and REPRESENTATIVE then enrol
 * 2FA at their first sign-in, before they can do anything else.
 */
export async function acceptInvitation(
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<boolean> {
  await enforceRateLimit("invitationAccept", ctx.ipHash);
  const parsed = z
    .strictObject({ token: z.string().max(100), password: z.string().max(1024) })
    .safeParse(input);
  if (!parsed.success) return false;
  const preview = await previewInvitation(parsed.data.token, now);
  if (!preview) return false;
  const hashed = await hashNewPassword(parsed.data.password, preview);
  if (!hashed.ok) throw fieldError("password", hashed.message);

  return db.$transaction(async (tx) => {
    const tokenHash = hashToken(parsed.data.token);
    const inv = await tx.invitationToken.findUnique({ where: { tokenHash } });
    if (!inv) return false;
    const used = await tx.invitationToken.updateMany({
      where: { id: inv.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (used.count !== 1) return false;
    const activated = await tx.user.updateMany({
      where: { email: inv.email, status: "INVITED" },
      data: {
        passwordHash: hashed.hash,
        status: "ACTIVE",
        role: inv.role,
        emailVerifiedAt: now,
        passwordChangedAt: now,
      },
    });
    if (activated.count !== 1) throw new NotFoundError();
    const user = await tx.user.findUniqueOrThrow({
      where: { email: inv.email },
      select: { id: true },
    });
    await writeAudit(tx, GUEST, {
      action: "invitation.accept",
      targetType: "User",
      targetId: user.id,
      metadata: { role: inv.role, invitationId: inv.id },
      ...ctx,
    });
    return true;
  });
}

// ------------------------------------------------------------------ user management

export interface AdminUserDTO {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  twoFactorEnabled: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

/** ADMIN only. Staff accounts (customers are managed in later parts). */
export async function listStaffForAdmin(actor: Actor): Promise<AdminUserDTO[]> {
  authorize(actor, "user.invite", SYSTEM);
  const rows = await db.user.findMany({
    where: { role: { in: [...STAFF_ROLE_VALUES] } },
    orderBy: [{ role: "asc" }, { name: "asc" }],
    take: 500,
  });
  return rows.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    twoFactorEnabled: u.totpEnabledAt !== null,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  }));
}

async function serializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "P2034" && attempt < 2) continue; // serialization failure: retry
      throw err;
    }
  }
}

async function otherActiveAdmins(
  tx: Prisma.TransactionClient,
  excludeUserId: string,
): Promise<number> {
  return tx.user.count({ where: { role: "ADMIN", status: "ACTIVE", id: { not: excludeUserId } } });
}

export const changeRoleSchema = z.strictObject({
  userId: z.uuid(),
  role: staffRole,
  totpCode: z.string().max(20),
});

/**
 * ADMIN only, never on themselves. Staff roles only: a customer cannot be
 * turned into staff (staff are invited). Needs a fresh TOTP code. Unknown
 * users give NotFoundError.
 */
export async function changeUserRole(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  const data = parseInput(changeRoleSchema, input);
  authorize(actor, "user.changeRole", { type: "user", userId: data.userId });
  await assertFreshTotp(actor, data.totpCode, ctx, now);

  await serializable(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: data.userId },
      select: { id: true, role: true, status: true },
    });
    if (!target || target.role === "CUSTOMER") throw new NotFoundError();
    if (target.role === data.role) return;
    if (
      target.role === "ADMIN" &&
      target.status === "ACTIVE" &&
      (await otherActiveAdmins(tx, target.id)) === 0
    ) {
      throw new LastAdminError();
    }
    await tx.user.update({ where: { id: target.id }, data: { role: data.role } });
    const revoked = await revokeUserSessions(tx, target.id, now);
    await writeAudit(tx, actor, {
      action: "user.role_change",
      targetType: "User",
      targetId: target.id,
      metadata: { from: target.role, to: data.role, sessionsRevoked: revoked },
      ...ctx,
    });
  });
}

export const setActiveSchema = z.strictObject({
  userId: z.uuid(),
  active: z.enum(["true", "false"]).transform((v) => v === "true"),
  totpCode: z.string().max(20),
});

/**
 * ADMIN only, never on themselves. Deactivating suspends the account and
 * revokes its sessions; the last active ADMIN cannot be deactivated.
 * Reactivating an INVITED account is not possible (they accept the invite).
 */
export async function setUserActive(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  const data = parseInput(setActiveSchema, input);
  authorize(actor, "user.deactivate", { type: "user", userId: data.userId });
  await assertFreshTotp(actor, data.totpCode, ctx, now);

  await serializable(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: data.userId },
      select: { id: true, role: true, status: true, email: true },
    });
    if (!target) throw new NotFoundError();
    if (data.active) {
      if (target.status !== "SUSPENDED") return;
      await tx.user.update({
        where: { id: target.id },
        data: { status: "ACTIVE", failedLoginCount: 0, lockedUntil: null },
      });
      await writeAudit(tx, actor, {
        action: "user.reactivate",
        targetType: "User",
        targetId: target.id,
        ...ctx,
      });
      return;
    }
    if (target.status === "SUSPENDED") return;
    if (
      target.role === "ADMIN" &&
      target.status === "ACTIVE" &&
      (await otherActiveAdmins(tx, target.id)) === 0
    ) {
      throw new LastAdminError();
    }
    await tx.user.update({ where: { id: target.id }, data: { status: "SUSPENDED" } });
    if (target.status === "INVITED") {
      await tx.invitationToken.updateMany({
        where: { email: target.email, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    const revoked = await revokeUserSessions(tx, target.id, now);
    await writeAudit(tx, actor, {
      action: "user.deactivate",
      targetType: "User",
      targetId: target.id,
      metadata: { role: target.role, sessionsRevoked: revoked },
      ...ctx,
    });
  });
}

// ------------------------------------------------------------------ audit log

export interface AuditEntryDTO {
  id: string;
  createdAt: Date;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: unknown;
  requestId: string | null;
}

export const auditFilterSchema = z.strictObject({
  /** Exact action, or a prefix ending in "." such as "booking." */
  action: z
    .string()
    .trim()
    .max(60)
    .regex(/^[a-zA-Z_.]*$/)
    .optional(),
  actorRole: z
    .enum(["GUEST", "CUSTOMER", "PRACTITIONER", "REPRESENTATIVE", "ADMIN", "SYSTEM"])
    .optional(),
  targetType: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z]*$/)
    .optional(),
  targetId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/** Query-string values to audit filters, dropping anything that does not validate. */
export function parseAuditFilters(
  raw: Record<string, string | string[] | undefined>,
): z.output<typeof auditFilterSchema> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(auditFilterSchema.shape)) {
    const v = raw[key];
    const s = Array.isArray(v) ? v[0] : v;
    if (!s) continue;
    const one = auditFilterSchema.safeParse({ [key]: s });
    if (one.success) Object.assign(out, one.data);
  }
  return out;
}

/** ADMIN only. Most recent entries first, with optional filters (Part 7). */
export async function listAuditLog(
  actor: Actor,
  opts: { take?: number; filters?: unknown } = {},
): Promise<AuditEntryDTO[]> {
  authorize(actor, "auditLog.read", SYSTEM);
  const f = parseInput(auditFilterSchema, opts.filters ?? {});
  const where: Prisma.AuditLogWhereInput = {};
  if (f.action) where.action = f.action.endsWith(".") ? { startsWith: f.action } : f.action;
  if (f.actorRole) where.actorRole = f.actorRole;
  if (f.targetType) where.targetType = f.targetType;
  if (f.targetId) where.targetId = f.targetId;
  if (f.from || f.to) {
    where.createdAt = {
      ...(f.from ? { gte: istWallClockToUtc(f.from, 0) } : {}),
      ...(f.to ? { lt: istWallClockToUtc(addDays(f.to, 1), 0) } : {}),
    };
  }
  const rows = await db.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(opts.take ?? 100, 1), 500),
  });
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    actorUserId: r.actorUserId,
    actorRole: r.actorRole,
    action: r.action,
    targetType: r.targetType,
    targetId: r.targetId,
    metadata: r.metadata,
    requestId: r.requestId,
  }));
}
