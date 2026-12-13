/**
 * Customer privacy rights (Part 9): data requests, the signed-in customer's
 * own data export, anonymising for a deletion request (ADMIN), and the
 * retention job that erases old sensitive fields.
 *
 * What "deletion" keeps: the booking row with its reference, dates, status,
 * service, fee, payment, charges, consent records, status history and the
 * audit log, which the business must keep. What it removes: names, the
 * mobile number, the address, access instructions, health text, feedback
 * comments and every staff note about the booking.
 */
import "server-only";

import { z } from "zod";

import { sanitizeText } from "@/lib/validation/text";

import type { Prisma } from "@/generated/prisma/client";
import type { DataRequestType } from "@/generated/prisma/enums";
import { fieldCipher } from "@/lib/security/fieldCipher";
import { formatReferenceCode } from "@/lib/utils/referenceCode";
import { dbDateToString } from "@/lib/utils/time";
import { type Actor, requireRole } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { db, type Tx } from "@/server/db";
import type { CustomerDataExportDTO } from "@/server/dto/customerVisit";
import { NotFoundError, parseInput, WorkflowError } from "@/server/errors";
import type { RequestContext } from "@/server/requestContext";

import { SYSTEM_AUDIT_ACTOR, writeAudit } from "./audit";
import { BOOKING_ENC } from "./bookings";
import { FEEDBACK_CONTEXT } from "./customerVisits";
import { assertFreshTotp } from "./mfa";
import { loadSettings } from "./settings";

const DATA_REQUEST_DETAILS_CONTEXT = "DataRequest.details";
export const DATA_REQUEST_DETAILS_MAX = 1000;
/** What replaces a removed name. */
const REMOVED_NAME = "Removed";

export const dataRequestSchema = z
  .strictObject({
    type: z.enum(["EXPORT", "CORRECTION", "DELETE", "WITHDRAW_CONTACT"], {
      error: "Please choose what you would like us to do.",
    }),
    details: z
      .string()
      .max(DATA_REQUEST_DETAILS_MAX * 4)
      .optional()
      .transform((s) => sanitizeText(s ?? "", { multiline: true }))
      .pipe(
        z.string().max(DATA_REQUEST_DETAILS_MAX, {
          error: `Please keep this under ${DATA_REQUEST_DETAILS_MAX} characters.`,
        }),
      ),
  })
  .superRefine((v, ctx) => {
    if (v.type === "CORRECTION" && v.details.length < 3) {
      ctx.addIssue({
        code: "custom",
        path: ["details"],
        message: "Please tell us what is wrong and what it should say.",
      });
    }
  });
export type DataRequestInput = z.output<typeof dataRequestSchema>;

class DuplicateDataRequestError extends WorkflowError {}

/**
 * Records a data request for ADMIN. Called by the privacy service after it has
 * verified who is asking: a signed-in customer (userId) or a guest who gave a
 * booking's reference and mobile number (bookingId). One open request of each
 * type per requester.
 */
export async function insertDataRequest(
  actor: Actor,
  subject: { userId: string } | { bookingId: string; reference: string },
  input: DataRequestInput,
  now: Date,
): Promise<void> {
  const where = "userId" in subject ? { userId: subject.userId } : { bookingId: subject.bookingId };
  const open = await db.dataRequest.count({
    where: { ...where, type: input.type, status: { in: ["OPEN", "IN_PROGRESS"] } },
  });
  if (open > 0) {
    throw new DuplicateDataRequestError(
      "We already have this request from you and are working on it. Our team will contact you.",
    );
  }
  await db.$transaction(async (tx) => {
    const dr = await tx.dataRequest.create({
      data: {
        type: input.type,
        userId: "userId" in subject ? subject.userId : null,
        bookingId: "bookingId" in subject ? subject.bookingId : null,
        requesterReference: "userId" in subject ? "Signed-in account" : subject.reference,
        detailsEnc: fieldCipher.encryptOptional(
          input.details || null,
          DATA_REQUEST_DETAILS_CONTEXT,
        ),
        createdAt: now,
      },
      select: { id: true },
    });
    await tx.staffTask.create({
      data: { type: "DATA_REQUEST", dataRequestId: dr.id, raisedByUserId: null, createdAt: now },
    });
    await writeAudit(tx, actor, {
      action: "dataRequest.create",
      targetType: "DataRequest",
      targetId: dr.id,
      metadata: { type: input.type, guest: !("userId" in subject) },
    });
  });
}

// ------------------------------------------------------------------ export

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** CUSTOMER only: everything held about their own account and its bookings. Audit-logged. */
export async function exportCustomerData(
  actor: Actor,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<CustomerDataExportDTO> {
  requireRole(actor, ["CUSTOMER"]);
  authorize(actor, "customerData.export", { type: "user", userId: actor.userId });
  const user = await db.user.findUnique({
    where: { id: actor.userId },
    select: {
      email: true,
      name: true,
      mobileE164: true,
      emailVerifiedAt: true,
      createdAt: true,
      consentRecords: {
        select: { type: true, policyVersion: true, acceptedAt: true, withdrawnAt: true },
      },
      dataRequests: { select: { type: true, status: true, createdAt: true } },
      oauthIdentities: { select: { provider: true, createdAt: true } },
    },
  });
  if (!user) throw new NotFoundError();
  const bookings = await db.booking.findMany({
    // Only bookings linked to this account. Never matched by mobile number.
    where: { userId: actor.userId },
    orderBy: { createdAt: "asc" },
    include: {
      requestedService: { select: { name: true } },
      finalService: { select: { name: true } },
      deliveredService: { select: { name: true } },
      concern: { select: { label: true } },
      assignedPractitioner: { select: { displayName: true } },
      followUpOf: { select: { referenceCode: true } },
      payment: { select: { amountPaise: true, method: true, collectedAt: true } },
      charges: { select: { type: true, amountPaise: true, status: true, createdAt: true } },
      feedback: { select: { rating: true, commentEnc: true, createdAt: true } },
      consentRecords: {
        select: { type: true, policyVersion: true, acceptedAt: true, withdrawnAt: true },
      },
    },
  });
  await writeAudit(db, actor, {
    action: "customerData.export",
    targetType: "User",
    targetId: actor.userId,
    metadata: { bookings: bookings.length },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  const dec = (v: string | null, context: string) => fieldCipher.decryptOptional(v, context);
  return {
    exportedAt: now.toISOString(),
    account: {
      email: user.email,
      name: user.name,
      mobile: user.mobileE164,
      emailVerifiedAt: iso(user.emailVerifiedAt),
      createdAt: user.createdAt.toISOString(),
      linkedSignIns: user.oauthIdentities.map((i) => ({
        provider: i.provider,
        linkedAt: i.createdAt.toISOString(),
      })),
    },
    consents: [...user.consentRecords, ...bookings.flatMap((b) => b.consentRecords)].map((c) => ({
      type: c.type,
      policyVersion: c.policyVersion,
      acceptedAt: c.acceptedAt.toISOString(),
      withdrawnAt: iso(c.withdrawnAt),
    })),
    bookings: bookings.map((b) => ({
      reference: formatReferenceCode(b.referenceCode),
      status: b.status,
      createdAt: b.createdAt.toISOString(),
      contactName: b.contactName,
      contactMobile: b.contactMobileE164,
      bookingFor: b.bookingFor,
      patientName: b.patientName,
      patientAgeBand: b.patientAgeBand,
      service: (b.deliveredService ?? b.finalService ?? b.requestedService)?.name ?? null,
      concern: b.concern?.label ?? null,
      concernText: dec(b.concernTextEnc, BOOKING_ENC.concernText),
      existingCondition: dec(b.existingConditionEnc, BOOKING_ENC.existingCondition),
      accessibilityNeeds: dec(b.accessibilityNeedsEnc, BOOKING_ENC.accessibilityNeeds),
      address: dec(b.addressLineEnc, BOOKING_ENC.addressLine),
      landmark: dec(b.landmarkEnc, BOOKING_ENC.landmark),
      accessInstructions: dec(b.accessInstructionsEnc, BOOKING_ENC.accessInstructions),
      locality: b.locality,
      pinCode: b.pinCode,
      preferredDate: dbDateToString(b.preferredDate),
      preferredTimeSlot: b.preferredTimeSlot,
      arrivalWindowStart: iso(b.arrivalWindowStart),
      arrivalWindowEnd: iso(b.arrivalWindowEnd),
      quotedFeePaise: b.quotedFeePaise,
      practitionerName: b.assignedPractitioner?.displayName ?? null,
      completedAt: iso(b.completedAt),
      cancelledAt: iso(b.cancelledAt),
      payment: b.payment
        ? {
            amountPaise: b.payment.amountPaise,
            method: b.payment.method,
            collectedAt: iso(b.payment.collectedAt),
          }
        : null,
      charges: b.charges.map((c) => ({
        type: c.type,
        amountPaise: c.amountPaise,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
      })),
      feedback: b.feedback
        ? {
            rating: b.feedback.rating,
            comment: dec(b.feedback.commentEnc, FEEDBACK_CONTEXT),
            createdAt: b.feedback.createdAt.toISOString(),
          }
        : null,
      followUpOf: b.followUpOf ? formatReferenceCode(b.followUpOf.referenceCode) : null,
      detailsErased: b.sensitiveErasedAt !== null,
    })),
    dataRequests: user.dataRequests.map((d) => ({
      type: d.type,
      status: d.status,
      createdAt: d.createdAt.toISOString(),
    })),
  };
}

// ------------------------------------------------------------------ erasing

/** The encrypted sensitive fields of a booking and everything hanging off it. Pure data. */
const SENSITIVE_BOOKING_FIELDS = {
  addressLineEnc: null,
  landmarkEnc: null,
  accessInstructionsEnc: null,
  concernTextEnc: null,
  existingConditionEnc: null,
  accessibilityNeedsEnc: null,
  visitOutcomeNoteEnc: null,
} satisfies Prisma.BookingUpdateManyMutationInput;

/** Clears the sensitive fields of the given bookings and their notes. Returns how many bookings. */
async function eraseSensitive(tx: Tx, bookingIds: string[], now: Date): Promise<number> {
  if (bookingIds.length === 0) return 0;
  const res = await tx.booking.updateMany({
    where: { id: { in: bookingIds } },
    data: { ...SENSITIVE_BOOKING_FIELDS, sensitiveErasedAt: now },
  });
  await tx.communicationLog.updateMany({
    where: { bookingId: { in: bookingIds } },
    data: { noteEnc: null },
  });
  await tx.staffTask.updateMany({
    where: { bookingId: { in: bookingIds } },
    data: { noteEnc: null },
  });
  await tx.feedback.updateMany({
    where: { bookingId: { in: bookingIds } },
    data: { commentEnc: null },
  });
  await tx.visitNote.deleteMany({ where: { bookingId: { in: bookingIds } } });
  for (const id of bookingIds) {
    // BookingEvent is append-only; this owner function clears only its encrypted note.
    await tx.$queryRaw`SELECT somatrix_erase_booking_event_notes(${id}::uuid)::text AS n`;
  }
  return res.count;
}

const FINISHED = ["COMPLETED", "CANCELLED"] as const;

/**
 * ADMIN only, with a fresh 2FA code. Carries out a DELETE data request:
 * anonymises the requester's bookings (all bookings of the account, or the one
 * booking a guest identified) and, for an account, the account itself. Open
 * bookings must be finished or cancelled first. Marks the request Completed.
 */
export async function anonymiseForDataRequest(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ bookings: number }> {
  authorize(actor, "dataRequest.manage", SYSTEM);
  const { dataRequestId, totpCode } = parseInput(
    z.strictObject({ dataRequestId: z.uuid(), totpCode: z.string().max(20) }),
    input,
  );
  await assertFreshTotp(actor, totpCode, ctx, now);
  const dr = await db.dataRequest.findUnique({
    where: { id: dataRequestId },
    select: {
      type: true,
      status: true,
      userId: true,
      bookingId: true,
      user: { select: { role: true } },
    },
  });
  if (!dr) throw new NotFoundError();
  if (dr.type !== "DELETE")
    throw new WorkflowError("Only a deletion request can be carried out here.");
  if (dr.status !== "OPEN" && dr.status !== "IN_PROGRESS") {
    throw new WorkflowError("This request is already closed.");
  }
  if (dr.user && dr.user.role !== "CUSTOMER") {
    throw new WorkflowError("Staff accounts are not removed here. Deactivate them in Users.");
  }

  const bookings = await db.booking.findMany({
    where: {
      OR: [
        ...(dr.userId ? [{ userId: dr.userId }] : []),
        ...(dr.bookingId ? [{ id: dr.bookingId }] : []),
      ],
    },
    select: { id: true, status: true, referenceCode: true, contactMobileE164: true },
  });
  const open = bookings.filter((b) => !(FINISHED as readonly string[]).includes(b.status));
  if (open.length) {
    throw new WorkflowError(
      "Some requests are still open. Finish or cancel them first:",
      open.map((b) => formatReferenceCode(b.referenceCode)),
    );
  }
  const ids = bookings.map((b) => b.id);

  // Part 14 (finding F-04): contact form messages sent from the requester's own
  // mobile number or email address are personal data too. Matched only on the
  // identifiers already tied to this request (the account and its bookings).
  const account = dr.userId
    ? await db.user.findUnique({
        where: { id: dr.userId },
        select: { email: true, mobileE164: true },
      })
    : null;
  const mobiles = [
    ...new Set(
      [account?.mobileE164, ...bookings.map((b) => b.contactMobileE164)].filter(
        (m): m is string => typeof m === "string" && m.length > 0,
      ),
    ),
  ];
  const emails = account?.email ? [account.email] : [];

  await db.$transaction(async (tx) => {
    await eraseSensitive(tx, ids, now);
    const contactMatch = [
      ...(mobiles.length ? [{ mobileE164: { in: mobiles } }] : []),
      ...(emails.length ? [{ email: { in: emails, mode: "insensitive" as const } }] : []),
    ];
    // Deleted outright: a message keeps no record anyone needs, and the table
    // requires a mobile number or an email on every row.
    const contactMessages = contactMatch.length
      ? await tx.contactMessage.deleteMany({ where: { OR: contactMatch } })
      : { count: 0 };
    await tx.booking.updateMany({
      where: { id: { in: ids } },
      data: { contactName: REMOVED_NAME, contactMobileE164: null, anonymisedAt: now },
    });
    // The CHECK constraint needs a patient name when the visit was for someone else.
    await tx.booking.updateMany({
      where: { id: { in: ids }, bookingFor: "SOMEONE_ELSE" },
      data: { patientName: REMOVED_NAME },
    });
    await tx.booking.updateMany({
      where: { id: { in: ids }, bookingFor: "SELF" },
      data: { patientName: null },
    });
    if (dr.userId) {
      await tx.session.deleteMany({ where: { userId: dr.userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: dr.userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId: dr.userId } });
      await tx.oAuthIdentity.deleteMany({ where: { userId: dr.userId } });
      await tx.user.update({
        where: { id: dr.userId },
        data: {
          email: `deleted-${dr.userId}@deleted.invalid`,
          name: REMOVED_NAME,
          mobileE164: null,
          passwordHash: null,
          status: "SUSPENDED",
        },
      });
    }
    // The requests' own free text may be personal too.
    await tx.dataRequest.updateMany({
      where: {
        OR: [
          { id: dataRequestId },
          ...(dr.userId ? [{ userId: dr.userId }] : []),
          ...(ids.length ? [{ bookingId: { in: ids } }] : []),
        ],
      },
      data: { detailsEnc: null },
    });
    const res = await tx.dataRequest.updateMany({
      where: { id: dataRequestId, status: dr.status },
      data: { status: "COMPLETED", handledByUserId: actor.userId, completedAt: now },
    });
    if (res.count !== 1) throw new NotFoundError();
    await tx.staffTask.updateMany({
      where: { dataRequestId, status: "OPEN" },
      data: { status: "DONE", doneByUserId: actor.userId, doneAt: now },
    });
    await writeAudit(tx, actor, {
      action: "dataRequest.anonymise",
      targetType: "DataRequest",
      targetId: dataRequestId,
      metadata: {
        bookings: ids.length,
        account: dr.userId !== null,
        contactMessages: contactMessages.count,
      },
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
  });
  return { bookings: ids.length };
}

/**
 * ADMIN only. Carries out a "stop contacting me" request: the contact consent
 * of the account and of the requester's bookings is marked withdrawn. Marks
 * the request Completed.
 */
export async function applyContactWithdrawal(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  authorize(actor, "dataRequest.manage", SYSTEM);
  const { dataRequestId } = parseInput(z.strictObject({ dataRequestId: z.uuid() }), input);
  const dr = await db.dataRequest.findUnique({
    where: { id: dataRequestId },
    select: { type: true, status: true, userId: true, bookingId: true },
  });
  if (!dr) throw new NotFoundError();
  if (dr.type !== ("WITHDRAW_CONTACT" satisfies DataRequestType)) {
    throw new WorkflowError("Only a 'stop contacting me' request can be carried out here.");
  }
  if (dr.status !== "OPEN" && dr.status !== "IN_PROGRESS") {
    throw new WorkflowError("This request is already closed.");
  }
  await db.$transaction(async (tx) => {
    const consents = await tx.consentRecord.updateMany({
      where: {
        type: "CONTACT",
        withdrawnAt: null,
        OR: [
          ...(dr.userId ? [{ userId: dr.userId }, { booking: { userId: dr.userId } }] : []),
          ...(dr.bookingId ? [{ bookingId: dr.bookingId }] : []),
        ],
      },
      data: { withdrawnAt: now },
    });
    const res = await tx.dataRequest.updateMany({
      where: { id: dataRequestId, status: dr.status },
      data: { status: "COMPLETED", handledByUserId: actor.userId, completedAt: now },
    });
    if (res.count !== 1) throw new NotFoundError();
    await tx.staffTask.updateMany({
      where: { dataRequestId, status: "OPEN" },
      data: { status: "DONE", doneByUserId: actor.userId, doneAt: now },
    });
    await writeAudit(tx, actor, {
      action: "dataRequest.withdraw_contact",
      targetType: "DataRequest",
      targetId: dataRequestId,
      metadata: { consents: consents.count },
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
  });
}

// ------------------------------------------------------------------ retention job

const RETENTION_BATCH = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Scheduled job (POST /api/cron/retention). Does nothing unless the
 * retentionDaysSensitive setting is set (NEEDS LEGAL REVIEW; unset by
 * default). When set, erases the encrypted sensitive fields of bookings
 * completed or cancelled more than that many days ago. Names, the mobile
 * number, the reference, money and history are kept.
 */
export async function runRetentionJob(
  now: Date = new Date(),
): Promise<{ enabled: boolean; erased: number }> {
  const { retentionDaysSensitive: days } = await loadSettings();
  if (days === null) return { enabled: false, erased: 0 };
  const cutoff = new Date(now.getTime() - days * DAY_MS);
  let erased = 0;
  for (;;) {
    const batch = await db.booking.findMany({
      where: {
        sensitiveErasedAt: null,
        OR: [
          { status: "COMPLETED", completedAt: { lt: cutoff } },
          { status: "CANCELLED", cancelledAt: { lt: cutoff } },
        ],
      },
      select: { id: true },
      take: RETENTION_BATCH,
    });
    if (batch.length === 0) break;
    const count = await db.$transaction((tx) =>
      eraseSensitive(
        tx,
        batch.map((b) => b.id),
        now,
      ),
    );
    erased += count;
    if (batch.length < RETENTION_BATCH) break;
  }
  await writeAudit(db, SYSTEM_AUDIT_ACTOR, {
    action: "retention.erase_sensitive",
    targetType: "Booking",
    metadata: { days, erased },
  });
  return { enabled: true, erased };
}
