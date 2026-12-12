/**
 * After a visit (Part 9): receipts, feedback and follow-up requests.
 *
 * Functions named `...ForVerifiedBooking` are internal: they take a booking id
 * that src/server/services/customerVisitService.ts has already checked
 * (a tracking grant for that booking, or the signed-in customer who owns it).
 * Everything else authorizes with `can` itself. All return DTOs.
 */
import "server-only";

import { z } from "zod";

import { sanitizeText } from "@/lib/validation/text";

import { Prisma } from "@/generated/prisma/client";
import { fieldCipher } from "@/lib/security/fieldCipher";
import { formatReferenceCode } from "@/lib/utils/referenceCode";
import { type Actor, actorRoleOf, actorUserIdOf } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { db } from "@/server/db";
import type { FeedbackAdminDTO, FollowUpPrefillDTO, ReceiptDTO } from "@/server/dto/customerVisit";
import { WorkflowError } from "@/server/errors";
import type { RequestContext } from "@/server/requestContext";

import { writeAudit } from "./audit";
import { BOOKING_ENC } from "./bookings";
import { receiptAvailable } from "@/server/receipts/receiptRules";
import { publicServiceWhere } from "./services";

export const FEEDBACK_CONTEXT = "Feedback.comment";

// ------------------------------------------------------------------ receipts

/** Internal (see top). Null unless a receipt is available for this booking. */
export async function getReceiptForVerifiedBooking(bookingId: string): Promise<ReceiptDTO | null> {
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  const b = await db.booking.findUnique({
    where: { id: id.data },
    select: {
      id: true,
      referenceCode: true,
      status: true,
      visitOutcome: true,
      completedAt: true,
      deliveredService: { select: { name: true } },
      finalService: { select: { name: true } },
      requestedService: { select: { name: true } },
      assignedPractitioner: {
        select: {
          displayName: true,
          credentials: {
            where: { showToCustomers: true, verifiedAt: { not: null } },
            select: { type: true, title: true, issuer: true, number: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      payment: { select: { amountPaise: true, method: true, collectedAt: true } },
    },
  });
  if (!b || !receiptAvailable(b) || !b.completedAt || !b.assignedPractitioner) return null;
  const service = b.deliveredService ?? b.finalService ?? b.requestedService;
  if (!service) return null;
  return {
    bookingId: b.id,
    reference: formatReferenceCode(b.referenceCode),
    visitDate: b.completedAt,
    serviceName: service.name,
    practitioner: {
      displayName: b.assignedPractitioner.displayName,
      credentials: b.assignedPractitioner.credentials.map((c) => ({
        type: c.type,
        title: c.title,
        issuer: c.issuer,
        // Registration numbers are printed; other credential numbers stay private.
        number: c.type === "REGISTRATION" ? c.number : null,
      })),
    },
    amountPaise: b.payment!.amountPaise,
    paymentMethod: b.payment!.method!,
    collectedAt: b.payment!.collectedAt!,
  };
}

// ------------------------------------------------------------------ feedback

export const FEEDBACK_COMMENT_MAX = 1000;

export const feedbackSchema = z.strictObject({
  rating: z.coerce
    .number({ error: "Please choose a rating from 1 to 5." })
    .int({ error: "Please choose a rating from 1 to 5." })
    .min(1, { error: "Please choose a rating from 1 to 5." })
    .max(5, { error: "Please choose a rating from 1 to 5." }),
  comment: z
    .string()
    .max(FEEDBACK_COMMENT_MAX * 4)
    .optional()
    .transform((s) => sanitizeText(s ?? "", { multiline: true }))
    .pipe(
      z.string().max(FEEDBACK_COMMENT_MAX, {
        error: `Please keep your comment under ${FEEDBACK_COMMENT_MAX} characters.`,
      }),
    )
    .transform((s) => (s === "" ? null : s)),
});
export type FeedbackInput = z.output<typeof feedbackSchema>;

export class FeedbackNotAllowedError extends WorkflowError {}

/**
 * Internal (see top). One rating per booking, only once it is Completed.
 * The unique index on Feedback.bookingId makes "once" hold under races too.
 */
export async function insertFeedbackForVerifiedBooking(
  actor: Actor,
  bookingId: string,
  input: FeedbackInput,
  now: Date,
): Promise<void> {
  const b = await db.booking.findUnique({
    where: { id: bookingId },
    select: { status: true, feedback: { select: { id: true } } },
  });
  if (!b) throw new FeedbackNotAllowedError("We could not find this visit.");
  if (b.status !== "COMPLETED") {
    throw new FeedbackNotAllowedError("You can leave feedback once the visit is completed.");
  }
  if (b.feedback)
    throw new FeedbackNotAllowedError("Thank you, we already have your feedback for this visit.");
  try {
    await db.feedback.create({
      data: {
        bookingId,
        rating: input.rating,
        commentEnc: fieldCipher.encryptOptional(input.comment, FEEDBACK_CONTEXT),
        createdAt: now,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new FeedbackNotAllowedError("Thank you, we already have your feedback for this visit.");
    }
    throw err;
  }
  await writeAudit(db, actor, {
    action: "feedback.create",
    targetType: "Booking",
    targetId: bookingId,
    metadata: {
      rating: input.rating,
      audience: actorRoleOf(actor),
      byUser: actorUserIdOf(actor) !== null,
    },
  });
}

/** ADMIN only (feedback is not published in v1). Newest first. Audit-logged: comments may be personal. */
export async function listFeedbackForAdmin(
  actor: Actor,
  ctx: RequestContext,
): Promise<FeedbackAdminDTO[]> {
  authorize(actor, "feedback.read", SYSTEM);
  const rows = await db.feedback.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      rating: true,
      commentEnc: true,
      createdAt: true,
      booking: {
        select: {
          id: true,
          referenceCode: true,
          deliveredService: { select: { name: true } },
          finalService: { select: { name: true } },
          requestedService: { select: { name: true } },
          assignedPractitioner: { select: { displayName: true } },
        },
      },
    },
  });
  await writeAudit(db, actor, {
    action: "feedback.list",
    targetType: "Feedback",
    metadata: { rows: rows.length },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  return rows.map((f) => ({
    bookingId: f.booking.id,
    reference: formatReferenceCode(f.booking.referenceCode),
    rating: f.rating,
    comment: fieldCipher.decryptOptional(f.commentEnc, FEEDBACK_CONTEXT),
    serviceName:
      (f.booking.deliveredService ?? f.booking.finalService ?? f.booking.requestedService)?.name ??
      null,
    practitionerName: f.booking.assignedPractitioner?.displayName ?? null,
    createdAt: f.createdAt,
  }));
}

// ------------------------------------------------------------------ follow-up requests

/**
 * Internal (see top). The values to fill the booking form with for a
 * follow-up of a Completed visit, or null. The address is decrypted only when
 * `withAddress` is true, which the service allows for the signed-in owner only.
 */
export async function getFollowUpPrefillForVerifiedBooking(
  bookingId: string,
  withAddress: boolean,
  now: Date = new Date(),
): Promise<FollowUpPrefillDTO | null> {
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  const b = await db.booking.findUnique({
    where: { id: id.data },
    select: {
      id: true,
      referenceCode: true,
      status: true,
      locality: true,
      pinCode: true,
      deliveredServiceId: true,
      finalServiceId: true,
      requestedServiceId: true,
      concernId: true,
      addressLineEnc: true,
      landmarkEnc: true,
      accessInstructionsEnc: true,
    },
  });
  if (!b || b.status !== "COMPLETED") return null;

  let need: string | null = null;
  const serviceId = b.deliveredServiceId ?? b.finalServiceId ?? b.requestedServiceId;
  if (serviceId) {
    const listed = await db.service.findFirst({
      where: { id: serviceId, ...publicServiceWhere(now) },
      select: { id: true },
    });
    if (listed) need = `service:${listed.id}`;
  }
  if (!need && b.concernId) {
    const concern = await db.concern.findFirst({
      where: { id: b.concernId, isActive: true },
      select: { id: true },
    });
    if (concern) need = `concern:${concern.id}`;
  }

  const address = withAddress && b.addressLineEnc !== null;
  return {
    followUpOfBookingId: b.id,
    followUpReference: formatReferenceCode(b.referenceCode),
    need,
    locality: b.locality,
    pinCode: b.pinCode,
    addressLine: address ? fieldCipher.decrypt(b.addressLineEnc!, BOOKING_ENC.addressLine) : null,
    landmark: address ? fieldCipher.decryptOptional(b.landmarkEnc, BOOKING_ENC.landmark) : null,
    accessInstructions: address
      ? fieldCipher.decryptOptional(b.accessInstructionsEnc, BOOKING_ENC.accessInstructions)
      : null,
  };
}

/**
 * Internal: the concern of the visit being followed up, so a follow-up that
 * picks a service still records why the customer first asked. Null when the
 * concern is no longer active.
 */
export async function activeConcernOf(bookingId: string): Promise<string | null> {
  const b = await db.booking.findUnique({ where: { id: bookingId }, select: { concernId: true } });
  if (!b?.concernId) return null;
  const c = await db.concern.findFirst({
    where: { id: b.concernId, isActive: true },
    select: { id: true },
  });
  return c?.id ?? null;
}
