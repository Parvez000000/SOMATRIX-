/**
 * Practitioner issues inbox (StaffTask) for operations staff (Part 7).
 * Notes are encrypted (they can mention a customer). Part 8 lets
 * practitioners raise issues; staff can add and close them here.
 */
import "server-only";

import { z } from "zod";

import { sanitizeText } from "@/lib/validation/text";

import type { PractitionerIssueKind, StaffTaskType } from "@/generated/prisma/enums";
import { fieldCipher } from "@/lib/security/fieldCipher";
import { formatReferenceCode, parseReferenceCode } from "@/lib/utils/referenceCode";
import { type Actor, OPERATIONS_ROLES, requireRole } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { db } from "@/server/db";
import { NotFoundError, parseInput, WorkflowError } from "@/server/errors";
import type { RequestContext } from "@/server/requestContext";

import { writeAudit } from "./audit";
import { fieldError } from "./practitioners";

const NOTE_CONTEXT = "StaffTask.note";

export const TASK_TYPE_LABELS: Readonly<Record<StaffTaskType, string>> = Object.freeze({
  PRACTITIONER_ISSUE: "Practitioner issue",
  DATA_REQUEST: "Data request",
  SERVICE_NOT_OFFERED: "Service not offered",
  OTHER: "Other",
});

export interface StaffTaskDTO {
  id: string;
  type: StaffTaskType;
  /** Set when a practitioner raised it from the portal (Part 8). */
  issueKind: PractitionerIssueKind | null;
  bookingId: string | null;
  bookingReference: string | null;
  note: string | null;
  raisedByName: string | null;
  createdAt: Date;
}

/** The task types shown on the Issues page (customer change requests have their own inbox). */
export const ISSUE_TASK_TYPES = ["PRACTITIONER_ISSUE", "SERVICE_NOT_OFFERED", "OTHER"] as const;

/** REPRESENTATIVE or ADMIN. Open tasks, oldest first. */
export async function listOpenStaffTasks(actor: Actor): Promise<StaffTaskDTO[]> {
  requireRole(actor, OPERATIONS_ROLES);
  authorize(actor, "staffTask.manage", SYSTEM);
  const rows = await db.staffTask.findMany({
    where: { status: "OPEN", type: { in: [...ISSUE_TASK_TYPES] } },
    orderBy: { createdAt: "asc" },
    take: 200,
    include: { booking: { select: { referenceCode: true } } },
  });
  const raisedBy = [...new Set(rows.map((r) => r.raisedByUserId).filter((x): x is string => !!x))];
  const users = raisedBy.length
    ? await db.user.findMany({ where: { id: { in: raisedBy } }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((t) => ({
    id: t.id,
    type: t.type,
    issueKind: t.issueKind,
    bookingId: t.bookingId,
    bookingReference: t.booking ? formatReferenceCode(t.booking.referenceCode) : null,
    note: t.noteEnc ? fieldCipher.decryptOptional(t.noteEnc, NOTE_CONTEXT) : null,
    raisedByName: t.raisedByUserId ? (names.get(t.raisedByUserId) ?? null) : null,
    createdAt: t.createdAt,
  }));
}

const text = (max: number, multiline = false) =>
  z
    .string()
    .max(max * 4)
    .transform((s) => sanitizeText(s, { multiline }))
    .pipe(z.string().max(max));

export const createSchema = z.strictObject({
  type: z.enum(["PRACTITIONER_ISSUE", "OTHER"]),
  bookingReference: text(20)
    .pipe(z.string().regex(/^[A-Za-z0-9-]*$/, { error: "Use a reference like SOM-XXXXX-XXXXX." }))
    .optional()
    .default(""),
  note: text(1000, true).pipe(z.string().min(3, { error: "Describe the issue in a few words." })),
});

/** REPRESENTATIVE or ADMIN. */
export async function createStaffTask(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
): Promise<void> {
  requireRole(actor, OPERATIONS_ROLES);
  authorize(actor, "staffTask.manage", SYSTEM);
  const data = parseInput(createSchema, input);
  let bookingId: string | null = null;
  if (data.bookingReference) {
    const code = parseReferenceCode(data.bookingReference);
    const b = code
      ? await db.booking.findUnique({ where: { referenceCode: code }, select: { id: true } })
      : null;
    if (!b) throw fieldError("bookingReference", "No request has this reference.");
    bookingId = b.id;
  }
  const task = await db.staffTask.create({
    data: {
      type: data.type,
      bookingId,
      raisedByUserId: actor.userId,
      noteEnc: fieldCipher.encrypt(data.note, NOTE_CONTEXT),
    },
    select: { id: true },
  });
  await writeAudit(db, actor, {
    action: "staffTask.create",
    targetType: "StaffTask",
    targetId: task.id,
    metadata: { type: data.type },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
}

/** REPRESENTATIVE or ADMIN. */
export async function markStaffTaskDone(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  requireRole(actor, OPERATIONS_ROLES);
  authorize(actor, "staffTask.manage", SYSTEM);
  const { taskId } = parseInput(z.strictObject({ taskId: z.uuid() }), input);
  const task = await db.staffTask.findUnique({ where: { id: taskId }, select: { type: true } });
  if (!task) throw new NotFoundError();
  // Data requests are handled by an ADMIN on the data requests page.
  if (task.type === "DATA_REQUEST") throw new NotFoundError();
  const res = await db.staffTask.updateMany({
    where: { id: taskId, status: "OPEN" },
    data: { status: "DONE", doneByUserId: actor.userId, doneAt: now },
  });
  if (res.count !== 1) throw new WorkflowError("This issue is already closed.");
  await writeAudit(db, actor, {
    action: "staffTask.done",
    targetType: "StaffTask",
    targetId: taskId,
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
}
