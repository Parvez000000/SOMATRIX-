/**
 * ADMIN-only management data for the /admin panel (Part 7): concerns,
 * completed visits for reconciliation (with CSV export), contact messages and
 * data requests. Every function authorizes with `can` first, so a
 * REPRESENTATIVE calling it directly is refused.
 */
import "server-only";

import { z } from "zod";

import { sanitizeText } from "@/lib/validation/text";

import type { DataRequestStatus, DataRequestType, PaymentMethod } from "@/generated/prisma/enums";
import { fieldCipher } from "@/lib/security/fieldCipher";
import { toCsv } from "@/lib/utils/csv";
import { formatReferenceCode } from "@/lib/utils/referenceCode";
import { addDays, formatIst, istDateString, istWallClockToUtc } from "@/lib/utils/time";
import type { Actor } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { db } from "@/server/db";
import { NotFoundError, parseInput } from "@/server/errors";
import type { RequestContext } from "@/server/requestContext";
import { assertServiceAllowed } from "@/server/services/serviceGuard";

import { writeAudit } from "./audit";
import { fieldError } from "./practitioners";

const clean = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((s) => sanitizeText(s))
    .pipe(z.string().max(max));

// ------------------------------------------------------------------ concerns

export interface AdminConcernDTO {
  id: string;
  slug: string;
  label: string;
  defaultServiceId: string | null;
  defaultServiceName: string | null;
  isActive: boolean;
  sortOrder: number;
}

/** ADMIN only. */
export async function listConcernsForAdmin(actor: Actor): Promise<AdminConcernDTO[]> {
  authorize(actor, "concern.manage", SYSTEM);
  const rows = await db.concern.findMany({
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    include: { defaultService: { select: { name: true } } },
  });
  return rows.map((c) => ({
    id: c.id,
    slug: c.slug,
    label: c.label,
    defaultServiceId: c.defaultServiceId,
    defaultServiceName: c.defaultService?.name ?? null,
    isActive: c.isActive,
    sortOrder: c.sortOrder,
  }));
}

export const concernSchema = z.strictObject({
  concernId: z.uuid().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: "Use lowercase letters, digits and hyphens." }),
  label: clean(80).pipe(
    z.string().min(2, { error: "Enter the concern as customers will see it." }),
  ),
  defaultServiceId: z
    .union([z.uuid(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
  isActive: z.enum(["true", "false"]).transform((v) => v === "true"),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
});

/**
 * ADMIN only. Create (no concernId) or update a concern. A concern is a
 * reason for an assessment, never a service, but the wet cupping guard still
 * applies so it can never appear in the list.
 */
export async function saveConcern(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
): Promise<void> {
  authorize(actor, "concern.manage", SYSTEM);
  const data = parseInput(concernSchema, input);
  assertServiceAllowed({ name: data.label, slug: data.slug });
  if (data.defaultServiceId) {
    const s = await db.service.findUnique({
      where: { id: data.defaultServiceId },
      select: { id: true },
    });
    if (!s) throw fieldError("defaultServiceId", "Choose a service from the list.");
  }
  const clash = await db.concern.findUnique({ where: { slug: data.slug }, select: { id: true } });
  if (clash && clash.id !== data.concernId)
    throw fieldError("slug", "Another concern uses this slug.");
  const fields = {
    slug: data.slug,
    label: data.label,
    defaultServiceId: data.defaultServiceId,
    isActive: data.isActive,
    sortOrder: data.sortOrder,
  };
  await db.$transaction(async (tx) => {
    let id = data.concernId;
    if (id) {
      const existing = await tx.concern.findUnique({ where: { id }, select: { id: true } });
      if (!existing) throw new NotFoundError();
      await tx.concern.update({ where: { id }, data: fields });
    } else {
      id = (await tx.concern.create({ data: fields, select: { id: true } })).id;
    }
    await writeAudit(tx, actor, {
      action: data.concernId ? "concern.update" : "concern.create",
      targetType: "Concern",
      targetId: id,
      metadata: { isActive: data.isActive },
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
  });
}

// ------------------------------------------------------------------ reconciliation

export interface CompletedVisitDTO {
  bookingId: string;
  reference: string;
  completedAt: Date;
  serviceName: string | null;
  practitionerName: string | null;
  quotedFeePaise: number | null;
  collectedPaise: number | null;
  paymentMethod: PaymentMethod | null;
  paymentNote: string | null;
}

export const rangeSchema = z.strictObject({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/** Defaults to the last 30 days (India calendar, both ends included). */
function rangeOf(input: unknown, now: Date) {
  const r = rangeSchema.safeParse(input);
  const today = istDateString(now);
  const to = (r.success && r.data.to) || today;
  const from = (r.success && r.data.from) || addDays(to, -30);
  return { from, to, start: istWallClockToUtc(from, 0), end: istWallClockToUtc(addDays(to, 1), 0) };
}

/** ADMIN only. Completed visits and the amounts practitioners recorded as collected. */
export async function listCompletedVisits(
  actor: Actor,
  range: unknown = {},
  now: Date = new Date(),
): Promise<{ from: string; to: string; visits: CompletedVisitDTO[]; totalCollectedPaise: number }> {
  authorize(actor, "reconciliation.read", SYSTEM);
  const r = rangeOf(range, now);
  const rows = await db.booking.findMany({
    where: { status: "COMPLETED", completedAt: { gte: r.start, lt: r.end } },
    orderBy: { completedAt: "asc" },
    take: 5000,
    select: {
      id: true,
      referenceCode: true,
      completedAt: true,
      quotedFeePaise: true,
      finalService: { select: { name: true } },
      requestedService: { select: { name: true } },
      assignedPractitioner: { select: { displayName: true } },
      payment: { select: { amountPaise: true, method: true, note: true } },
    },
  });
  const visits = rows.map((b) => ({
    bookingId: b.id,
    reference: formatReferenceCode(b.referenceCode),
    completedAt: b.completedAt!,
    serviceName: b.finalService?.name ?? b.requestedService?.name ?? null,
    practitionerName: b.assignedPractitioner?.displayName ?? null,
    quotedFeePaise: b.quotedFeePaise,
    collectedPaise: b.payment?.amountPaise ?? null,
    paymentMethod: b.payment?.method ?? null,
    paymentNote: b.payment?.note ?? null,
  }));
  return {
    from: r.from,
    to: r.to,
    visits,
    totalCollectedPaise: visits.reduce((sum, v) => sum + (v.collectedPaise ?? 0), 0),
  };
}

const rupees = (p: number | null) => (p === null ? "" : (p / 100).toFixed(2));

/** ADMIN only. The reconciliation list as CSV (formula cells neutralised). Audit-logged. */
export async function exportCompletedVisitsCsv(
  actor: Actor,
  range: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ filename: string; csv: string }> {
  const { from, to, visits } = await listCompletedVisits(actor, range, now);
  await writeAudit(db, actor, {
    action: "reconciliation.export",
    targetType: "Booking",
    metadata: { from, to, rows: visits.length },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  const csv = toCsv(
    [
      "Reference",
      "Completed (India time)",
      "Service",
      "Practitioner",
      "Quoted fee (Rs.)",
      "Collected (Rs.)",
      "Method",
      "Payment reference",
    ],
    visits.map((v) => [
      v.reference,
      formatIst(v.completedAt),
      v.serviceName,
      v.practitionerName,
      rupees(v.quotedFeePaise),
      rupees(v.collectedPaise),
      v.paymentMethod,
      v.paymentNote,
    ]),
  );
  return { filename: `somatrix-completed-visits-${from}-to-${to}.csv`, csv };
}

// ------------------------------------------------------------------ contact messages

const CONTACT_CONTEXT = "ContactMessage.message";

export interface ContactMessageSummaryDTO {
  id: string;
  name: string;
  status: "NEW" | "HANDLED";
  hasMobile: boolean;
  hasEmail: boolean;
  createdAt: Date;
}

/** ADMIN only. Newest first, without contact details or the message text. */
export async function listContactMessages(
  actor: Actor,
  status: unknown = "NEW",
): Promise<ContactMessageSummaryDTO[]> {
  authorize(actor, "contactMessage.read", SYSTEM);
  const s = z.enum(["NEW", "HANDLED"]).catch("NEW").parse(status);
  const rows = await db.contactMessage.findMany({
    where: { status: s },
    orderBy: { createdAt: s === "NEW" ? "asc" : "desc" },
    take: 200,
    select: { id: true, name: true, status: true, mobileE164: true, email: true, createdAt: true },
  });
  return rows.map((m) => ({
    id: m.id,
    name: m.name,
    status: m.status,
    hasMobile: m.mobileE164 !== null,
    hasEmail: m.email !== null,
    createdAt: m.createdAt,
  }));
}

export interface ContactMessageDTO extends ContactMessageSummaryDTO {
  mobileE164: string | null;
  email: string | null;
  message: string;
  handledAt: Date | null;
}

/** ADMIN only. Opening a message shows contact details, so it is audit-logged. */
export async function getContactMessage(
  actor: Actor,
  id: unknown,
  ctx: RequestContext,
): Promise<ContactMessageDTO | null> {
  authorize(actor, "contactMessage.read", SYSTEM);
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return null;
  const m = await db.contactMessage.findUnique({ where: { id: parsed.data } });
  if (!m) return null;
  await writeAudit(db, actor, {
    action: "contactMessage.view",
    targetType: "ContactMessage",
    targetId: m.id,
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  return {
    id: m.id,
    name: m.name,
    status: m.status,
    hasMobile: m.mobileE164 !== null,
    hasEmail: m.email !== null,
    createdAt: m.createdAt,
    mobileE164: m.mobileE164,
    email: m.email,
    message: fieldCipher.decrypt(m.messageEnc, CONTACT_CONTEXT),
    handledAt: m.handledAt,
  };
}

/** ADMIN only. */
export async function markContactMessageHandled(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  authorize(actor, "contactMessage.read", SYSTEM);
  const { messageId } = parseInput(z.strictObject({ messageId: z.uuid() }), input);
  const res = await db.contactMessage.updateMany({
    where: { id: messageId, status: "NEW" },
    data: { status: "HANDLED", handledByUserId: actor.userId, handledAt: now },
  });
  if (res.count !== 1) throw new NotFoundError();
  await writeAudit(db, actor, {
    action: "contactMessage.handled",
    targetType: "ContactMessage",
    targetId: messageId,
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
}

// ------------------------------------------------------------------ data requests

const DETAILS_CONTEXT = "DataRequest.details";

export interface DataRequestDTO {
  id: string;
  type: DataRequestType;
  status: DataRequestStatus;
  requesterReference: string;
  bookingReference: string | null;
  hasAccount: boolean;
  /** The account's email, so the admin can find the customer (null for guests). */
  accountEmail: string | null;
  /** DELETE requests: open bookings must be finished or cancelled before anonymising. */
  openBookingReferences: string[];
  details: string | null;
  createdAt: Date;
  completedAt: Date | null;
}

/** ADMIN only. Open and in-progress requests first, oldest first. Audit-logged (details may be personal). */
export async function listDataRequests(
  actor: Actor,
  ctx: RequestContext,
): Promise<DataRequestDTO[]> {
  authorize(actor, "dataRequest.manage", SYSTEM);
  const rows = await db.dataRequest.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    take: 200,
    include: {
      booking: { select: { referenceCode: true, status: true } },
      user: {
        select: {
          email: true,
          bookings: {
            where: { status: { notIn: ["COMPLETED", "CANCELLED"] } },
            select: { referenceCode: true },
          },
        },
      },
    },
  });
  await writeAudit(db, actor, {
    action: "dataRequest.list",
    targetType: "DataRequest",
    metadata: { rows: rows.length },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  return rows.map((d) => ({
    id: d.id,
    type: d.type,
    status: d.status,
    requesterReference: d.requesterReference,
    bookingReference: d.booking ? formatReferenceCode(d.booking.referenceCode) : null,
    hasAccount: d.userId !== null,
    accountEmail: d.user?.email ?? null,
    openBookingReferences: [
      ...(d.user?.bookings ?? []).map((b) => b.referenceCode),
      ...(d.booking && !["COMPLETED", "CANCELLED"].includes(d.booking.status)
        ? [d.booking.referenceCode]
        : []),
    ].map(formatReferenceCode),
    details: d.detailsEnc ? fieldCipher.decryptOptional(d.detailsEnc, DETAILS_CONTEXT) : null,
    createdAt: d.createdAt,
    completedAt: d.completedAt,
  }));
}

const DATA_STATUS_FLOW: Record<DataRequestStatus, readonly DataRequestStatus[]> = {
  OPEN: ["IN_PROGRESS", "REJECTED"],
  IN_PROGRESS: ["COMPLETED", "REJECTED"],
  COMPLETED: [],
  REJECTED: [],
};

/** ADMIN only. Moves a data request along OPEN -> IN_PROGRESS -> COMPLETED (or REJECTED). */
export async function setDataRequestStatus(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  authorize(actor, "dataRequest.manage", SYSTEM);
  const data = parseInput(
    z.strictObject({
      dataRequestId: z.uuid(),
      status: z.enum(["IN_PROGRESS", "COMPLETED", "REJECTED"]),
    }),
    input,
  );
  const current = await db.dataRequest.findUnique({
    where: { id: data.dataRequestId },
    select: { status: true, type: true },
  });
  if (!current) throw new NotFoundError();
  if (
    data.status === "COMPLETED" &&
    (current.type === "DELETE" || current.type === "WITHDRAW_CONTACT")
  ) {
    // These are completed only by carrying them out (Part 9), never by a status change alone.
    throw fieldError(
      "status",
      current.type === "DELETE"
        ? "Use “Anonymise now” to carry out a deletion request."
        : "Use “Stop contacting them” to carry out this request.",
    );
  }
  if (!DATA_STATUS_FLOW[current.status].includes(data.status)) {
    throw fieldError("status", "This change is not possible from the request's current status.");
  }
  await db.$transaction(async (tx) => {
    const res = await tx.dataRequest.updateMany({
      where: { id: data.dataRequestId, status: current.status },
      data: {
        status: data.status,
        handledByUserId: actor.userId,
        completedAt: data.status === "COMPLETED" || data.status === "REJECTED" ? now : null,
      },
    });
    if (res.count !== 1) throw new NotFoundError();
    await writeAudit(tx, actor, {
      action: "dataRequest.status",
      targetType: "DataRequest",
      targetId: data.dataRequestId,
      metadata: { from: current.status, to: data.status },
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
  });
}
