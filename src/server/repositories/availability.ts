/**
 * Practitioner availability: weekly rules and date exceptions, in Asia/Kolkata
 * wall-clock minutes. Editable by the practitioner themselves, by
 * representatives and by admins (`practitioner.editAvailability`). Every
 * change is audit-logged with who made it and what changed (codes and
 * numbers only).
 */
import "server-only";

import { z } from "zod";

import { dateOnlyToDb, dbDateToString } from "@/lib/utils/time";
import type { Actor } from "@/server/authz/actor";
import { authorize, authorizeOr404, SYSTEM } from "@/server/authz/can";
import { db, type Tx } from "@/server/db";
import type { AvailabilityDTO } from "@/server/dto/practitioner";
import { NotFoundError, parseInput, ValidationError } from "@/server/errors";
import type { RequestContext } from "@/server/requestContext";

import { writeAudit } from "./audit";

const MAX_RULES = 50;
const MAX_EXCEPTIONS = 200;

interface AvailabilityRows {
  id: string;
  displayName: string;
  availabilityRules: {
    id: string;
    weekday: number;
    startMinute: number;
    endMinute: number;
    validFrom: Date | null;
    validUntil: Date | null;
  }[];
  availabilityExceptions: {
    id: string;
    date: Date;
    kind: "UNAVAILABLE" | "EXTRA_AVAILABLE";
    startMinute: number | null;
    endMinute: number | null;
  }[];
}

export function toAvailabilityDTO(row: AvailabilityRows): AvailabilityDTO {
  return {
    practitionerId: row.id,
    displayName: row.displayName,
    rules: row.availabilityRules.map((r) => ({
      id: r.id,
      weekday: r.weekday,
      startMinute: r.startMinute,
      endMinute: r.endMinute,
      validFrom: r.validFrom ? dbDateToString(r.validFrom) : null,
      validUntil: r.validUntil ? dbDateToString(r.validUntil) : null,
    })),
    exceptions: row.availabilityExceptions.map((x) => ({
      id: x.id,
      date: dbDateToString(x.date),
      kind: x.kind,
      startMinute: x.startMinute,
      endMinute: x.endMinute,
    })),
  };
}

const availabilityInclude = {
  availabilityRules: { orderBy: [{ weekday: "asc" as const }, { startMinute: "asc" as const }] },
  availabilityExceptions: { orderBy: { date: "asc" as const } },
};

function fieldError(path: string, message: string): ValidationError {
  return new ValidationError(
    new z.ZodError([{ code: "custom", path: [path], message, input: undefined }]),
  );
}

/** "HH:MM" (24-hour) to minutes after midnight; "24:00" allowed as an end. */
const clock = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, { error: "Use a time like 09:30." })
  .transform((v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5)));

const optionalDate = z
  .union([z.literal(""), z.iso.date({ error: "Use a valid date." })])
  .optional()
  .transform((v) => (v ? v : null));

async function ownerFor(
  client: Pick<Tx, "practitionerProfile">,
  practitionerId: unknown,
): Promise<{ id: string; userId: string }> {
  const id = z.uuid().safeParse(practitionerId);
  if (!id.success) throw new NotFoundError();
  const row = await client.practitionerProfile.findUnique({
    where: { id: id.data },
    select: { id: true, userId: true },
  });
  if (!row) throw new NotFoundError();
  return row;
}

/** Practitioner (own), REPRESENTATIVE or ADMIN. */
export async function getAvailability(
  actor: Actor,
  practitionerId: unknown,
): Promise<AvailabilityDTO> {
  const owner = await ownerFor(db, practitionerId);
  authorizeOr404(actor, "practitioner.editAvailability", {
    type: "practitioner",
    userId: owner.userId,
  });
  const row = await db.practitionerProfile.findUniqueOrThrow({
    where: { id: owner.id },
    select: { id: true, displayName: true, ...availabilityInclude },
  });
  return toAvailabilityDTO(row);
}

/** REPRESENTATIVE and ADMIN: practitioners whose availability they can edit. */
export async function listPractitionersForOps(
  actor: Actor,
): Promise<{ id: string; displayName: string; status: string }[]> {
  authorize(actor, "practitioner.list", SYSTEM);
  return db.practitionerProfile.findMany({
    orderBy: { displayName: "asc" },
    select: { id: true, displayName: true, status: true },
    take: 1000,
  });
}

export const ruleSchema = z
  .strictObject({
    practitionerId: z.uuid(),
    weekday: z.coerce.number().int().min(0).max(6),
    start: clock,
    end: clock,
    validFrom: optionalDate,
    validUntil: optionalDate,
  })
  .refine((v) => v.start < v.end, {
    error: "The end time must be after the start time.",
    path: ["end"],
  })
  .refine((v) => v.validFrom === null || v.validUntil === null || v.validFrom <= v.validUntil, {
    error: "The end date must be on or after the start date.",
    path: ["validUntil"],
  });

export async function addWeeklyRule(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<{ id: string }> {
  const data = parseInput(ruleSchema, input);
  const owner = await ownerFor(db, data.practitionerId);
  authorizeOr404(actor, "practitioner.editAvailability", {
    type: "practitioner",
    userId: owner.userId,
  });
  return db.$transaction(async (tx) => {
    if ((await tx.availabilityRule.count({ where: { practitionerId: owner.id } })) >= MAX_RULES) {
      throw fieldError("weekday", `At most ${MAX_RULES} weekly times.`);
    }
    const rule = await tx.availabilityRule.create({
      data: {
        practitionerId: owner.id,
        weekday: data.weekday,
        startMinute: data.start,
        endMinute: data.end,
        validFrom: data.validFrom ? dateOnlyToDb(data.validFrom) : null,
        validUntil: data.validUntil ? dateOnlyToDb(data.validUntil) : null,
        updatedByUserId: actor.userId,
      },
      select: { id: true },
    });
    await writeAudit(tx, actor, {
      action: "availability.rule_add",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      metadata: {
        ruleId: rule.id,
        weekday: data.weekday,
        startMinute: data.start,
        endMinute: data.end,
        validFrom: data.validFrom,
        validUntil: data.validUntil,
      },
      ...ctx,
    });
    return rule;
  });
}

export const removeSchema = z.strictObject({ id: z.uuid() });

export async function removeWeeklyRule(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<void> {
  const { id } = parseInput(removeSchema, input);
  const rule = await db.availabilityRule.findUnique({
    where: { id },
    include: { practitioner: { select: { userId: true } } },
  });
  if (!rule) throw new NotFoundError();
  authorizeOr404(actor, "practitioner.editAvailability", {
    type: "practitioner",
    userId: rule.practitioner.userId,
  });
  await db.$transaction(async (tx) => {
    await tx.availabilityRule.delete({ where: { id } });
    await writeAudit(tx, actor, {
      action: "availability.rule_remove",
      targetType: "PractitionerProfile",
      targetId: rule.practitionerId,
      metadata: {
        ruleId: id,
        weekday: rule.weekday,
        startMinute: rule.startMinute,
        endMinute: rule.endMinute,
      },
      ...ctx,
    });
  });
}

export const exceptionSchema = z
  .strictObject({
    practitionerId: z.uuid(),
    date: z.iso.date({ error: "Choose a date." }),
    kind: z.enum(["UNAVAILABLE", "EXTRA_AVAILABLE"], { error: "Choose available or unavailable." }),
    start: z.union([z.literal(""), clock]).optional(),
    end: z.union([z.literal(""), clock]).optional(),
  })
  .transform((v) => ({
    ...v,
    start: typeof v.start === "number" ? v.start : null,
    end: typeof v.end === "number" ? v.end : null,
  }))
  .refine((v) => (v.start === null) === (v.end === null), {
    error: "Give both a start and an end time, or neither for the whole day.",
    path: ["end"],
  })
  .refine((v) => v.start === null || v.end === null || v.start < v.end, {
    error: "The end time must be after the start time.",
    path: ["end"],
  });

export async function addAvailabilityException(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<{ id: string }> {
  const data = parseInput(exceptionSchema, input);
  const owner = await ownerFor(db, data.practitionerId);
  authorizeOr404(actor, "practitioner.editAvailability", {
    type: "practitioner",
    userId: owner.userId,
  });
  return db.$transaction(async (tx) => {
    const count = await tx.availabilityException.count({ where: { practitionerId: owner.id } });
    if (count >= MAX_EXCEPTIONS)
      throw fieldError("date", `At most ${MAX_EXCEPTIONS} date changes.`);
    const exc = await tx.availabilityException.create({
      data: {
        practitionerId: owner.id,
        date: dateOnlyToDb(data.date),
        kind: data.kind,
        startMinute: data.start,
        endMinute: data.end,
        updatedByUserId: actor.userId,
      },
      select: { id: true },
    });
    await writeAudit(tx, actor, {
      action: "availability.exception_add",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      metadata: {
        exceptionId: exc.id,
        date: data.date,
        kind: data.kind,
        startMinute: data.start,
        endMinute: data.end,
      },
      ...ctx,
    });
    return exc;
  });
}

export async function removeAvailabilityException(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<void> {
  const { id } = parseInput(removeSchema, input);
  const exc = await db.availabilityException.findUnique({
    where: { id },
    include: { practitioner: { select: { userId: true } } },
  });
  if (!exc) throw new NotFoundError();
  authorizeOr404(actor, "practitioner.editAvailability", {
    type: "practitioner",
    userId: exc.practitioner.userId,
  });
  await db.$transaction(async (tx) => {
    await tx.availabilityException.delete({ where: { id } });
    await writeAudit(tx, actor, {
      action: "availability.exception_remove",
      targetType: "PractitionerProfile",
      targetId: exc.practitionerId,
      metadata: { exceptionId: id, date: dbDateToString(exc.date), kind: exc.kind },
      ...ctx,
    });
  });
}

/** PRACTITIONER: their own profile id, or null when the record does not exist yet. */
export async function ownPractitionerId(actor: Actor): Promise<string | null> {
  if (actor.kind !== "user" || actor.role !== "PRACTITIONER") return null;
  const row = await db.practitionerProfile.findUnique({
    where: { userId: actor.userId },
    select: { id: true },
  });
  return row?.id ?? null;
}
