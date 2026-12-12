/**
 * Services. Every create, update and activate path runs the wet cupping
 * guard (src/server/services/serviceGuard.ts). There is no other write path.
 */
import "server-only";

import { z } from "zod";

import { requiredPlain } from "@/lib/validation/text";

import type { Prisma } from "@/generated/prisma/client";
import type { Actor } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { dateOnlyToDb, istDateString } from "@/lib/utils/time";
import { db, type Tx } from "@/server/db";
import type { AdminServiceDTO, PublicServiceDTO } from "@/server/dto/catalog";
import { NotFoundError, parseInput } from "@/server/errors";
import { assertServiceAllowed, isExcludedServiceText } from "@/server/services/serviceGuard";

import { writeAudit } from "./audit";

/**
 * A qualifying practitioner (CLAUDE.md, Part 5): account ACTIVE, practitioner
 * VERIFIED (so not suspended), identity verified, no required credential that
 * is expired or unverified, and covers at least one active coverage pin code.
 * The eligibility rules for assignment (src/server/practitioners/eligibility.ts)
 * apply the same checks per booking.
 */
export function qualifyingPractitionerWhere(now: Date): Prisma.PractitionerProfileWhereInput {
  const today = dateOnlyToDb(istDateString(now));
  return {
    status: "VERIFIED",
    identityVerifiedAt: { not: null },
    user: { status: "ACTIVE" },
    credentials: {
      none: { isRequired: true, OR: [{ expiresAt: { lt: today } }, { verifiedAt: null }] },
    },
    coverage: { some: { area: { isActive: true } } },
  };
}

/**
 * The ONE rule for which services the public sees and can request: active,
 * and either ALWAYS shown or with at least one qualifying practitioner holding
 * an approval for it that is not revoked. Wet cupping can never match (the
 * guard runs on every write and again on the result).
 */
export function publicServiceWhere(now: Date): Prisma.ServiceWhereInput {
  return {
    isActive: true,
    OR: [
      { visibilityRule: "ALWAYS" },
      {
        visibilityRule: "NEEDS_APPROVED_PRACTITIONER",
        approvals: {
          some: { revokedAt: null, practitioner: qualifyingPractitionerWhere(now) },
        },
      },
    ],
  };
}

type ServiceRow = Prisma.ServiceGetPayload<object>;

function toPublic(s: ServiceRow): PublicServiceDTO {
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    description: s.description,
    defaultDurationMinutes: s.defaultDurationMinutes,
    feeGuidanceMinPaise: s.feeGuidanceMinPaise,
    feeGuidanceMaxPaise: s.feeGuidanceMaxPaise,
  };
}

function notExcluded(s: { name: string; slug: string }): boolean {
  // Belt and braces: never publish an excluded service, even if one got in.
  return !isExcludedServiceText(s.name) && !isExcludedServiceText(s.slug);
}

/**
 * Anyone (guest included). The services page, the booking form and the
 * representative's service dropdown all use this list.
 */
export async function getPublicServices(now: Date = new Date()): Promise<PublicServiceDTO[]> {
  const rows = await db.service.findMany({
    where: publicServiceWhere(now),
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.filter(notExcluded).map(toPublic);
}

/**
 * Re-check one service at the moment it is used (booking creation, a
 * representative changing the service). Never trusts a list the client saw.
 */
export async function isPublicService(
  serviceId: string,
  now: Date = new Date(),
  client: Pick<Tx, "service"> = db,
): Promise<boolean> {
  const row = await client.service.findFirst({
    where: { id: serviceId, ...publicServiceWhere(now) },
    select: { name: true, slug: true },
  });
  return row !== null && notExcluded(row);
}

/** ADMIN only. */
export async function listServicesForAdmin(actor: Actor): Promise<AdminServiceDTO[]> {
  authorize(actor, "service.manage", SYSTEM);
  const [rows, publicIds] = await Promise.all([
    db.service.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.service.findMany({ where: publicServiceWhere(new Date()), select: { id: true } }),
  ]);
  const listed = new Set(publicIds.map((r) => r.id));
  return rows.map((s) => ({
    ...toPublic(s),
    visibilityRule: s.visibilityRule,
    isActive: s.isActive,
    sortOrder: s.sortOrder,
    isPubliclyListed: listed.has(s.id) && notExcluded(s),
  }));
}

const paise = z.number().int().min(0).max(10_000_000).nullable();

const serviceFields = {
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: "Use lowercase letters, digits and hyphens." }),
  name: requiredPlain(80, "Name", { min: 2, tooShort: "Enter a name of at least 2 characters." }),
  description: requiredPlain(1000, "Description", { multiline: true }),
  visibilityRule: z.enum(["ALWAYS", "NEEDS_APPROVED_PRACTITIONER"]),
  defaultDurationMinutes: z.number().int().min(15).max(480),
  feeGuidanceMinPaise: paise.default(null),
  feeGuidanceMaxPaise: paise.default(null),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
};

const feeOrder = (v: {
  feeGuidanceMinPaise?: number | null;
  feeGuidanceMaxPaise?: number | null;
}) =>
  v.feeGuidanceMinPaise == null ||
  v.feeGuidanceMaxPaise == null ||
  v.feeGuidanceMinPaise <= v.feeGuidanceMaxPaise;

export const createServiceSchema = z.strictObject(serviceFields).refine(feeOrder, {
  error: "Minimum fee must not be above the maximum.",
  path: ["feeGuidanceMinPaise"],
});

export const updateServiceSchema = z
  .strictObject({
    slug: serviceFields.slug.optional(),
    name: serviceFields.name.optional(),
    description: serviceFields.description.optional(),
    visibilityRule: serviceFields.visibilityRule.optional(),
    defaultDurationMinutes: serviceFields.defaultDurationMinutes.optional(),
    feeGuidanceMinPaise: paise.optional(),
    feeGuidanceMaxPaise: paise.optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .refine(feeOrder, {
    error: "Minimum fee must not be above the maximum.",
    path: ["feeGuidanceMinPaise"],
  });

/** ADMIN only. New services start inactive. */
export async function createService(actor: Actor, input: unknown): Promise<AdminServiceDTO> {
  authorize(actor, "service.manage", SYSTEM);
  const data = parseInput(createServiceSchema, input);
  assertServiceAllowed(data);
  const created = await db.$transaction(async (tx) => {
    const s = await tx.service.create({ data: { ...data, isActive: false } });
    await writeAudit(tx, actor, {
      action: "service.create",
      targetType: "Service",
      targetId: s.id,
    });
    return s;
  });
  return (await listServicesForAdmin(actor)).find((s) => s.id === created.id)!;
}

/** ADMIN only. */
export async function updateService(
  actor: Actor,
  serviceId: string,
  input: unknown,
): Promise<AdminServiceDTO> {
  authorize(actor, "service.manage", SYSTEM);
  const id = parseInput(z.uuid(), serviceId);
  const patch = parseInput(updateServiceSchema, input);
  await db.$transaction(async (tx) => {
    const current = await tx.service.findUnique({ where: { id } });
    if (!current) throw new NotFoundError();
    // Validate the merged result as a whole (fee order, guard).
    const next = parseInput(createServiceSchema, {
      slug: patch.slug ?? current.slug,
      name: patch.name ?? current.name,
      description: patch.description ?? current.description,
      visibilityRule: patch.visibilityRule ?? current.visibilityRule,
      defaultDurationMinutes: patch.defaultDurationMinutes ?? current.defaultDurationMinutes,
      feeGuidanceMinPaise:
        patch.feeGuidanceMinPaise !== undefined
          ? patch.feeGuidanceMinPaise
          : current.feeGuidanceMinPaise,
      feeGuidanceMaxPaise:
        patch.feeGuidanceMaxPaise !== undefined
          ? patch.feeGuidanceMaxPaise
          : current.feeGuidanceMaxPaise,
      sortOrder: patch.sortOrder ?? current.sortOrder,
    });
    assertServiceAllowed(next);
    await tx.service.update({ where: { id }, data: patch });
    await writeAudit(tx, actor, { action: "service.update", targetType: "Service", targetId: id });
  });
  return (await listServicesForAdmin(actor)).find((s) => s.id === id)!;
}

/**
 * ADMIN only. Activating (publishing) re-runs the guard. A
 * NEEDS_APPROVED_PRACTITIONER service is only listed publicly once a
 * qualifying practitioner is approved for it (see publicServiceWhere).
 */
export async function setServiceActive(
  actor: Actor,
  serviceId: string,
  isActive: boolean,
): Promise<AdminServiceDTO> {
  authorize(actor, "service.manage", SYSTEM);
  const id = parseInput(z.uuid(), serviceId);
  const active = parseInput(z.boolean(), isActive);
  await db.$transaction(async (tx) => {
    const current = await tx.service.findUnique({ where: { id } });
    if (!current) throw new NotFoundError();
    if (active) assertServiceAllowed(current);
    await tx.service.update({ where: { id }, data: { isActive: active } });
    await writeAudit(tx, actor, {
      action: active ? "service.activate" : "service.deactivate",
      targetType: "Service",
      targetId: id,
    });
  });
  return (await listServicesForAdmin(actor)).find((s) => s.id === id)!;
}
