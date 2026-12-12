/**
 * Customers' cancellation and rescheduling requests, and the charges they can
 * create (Part 7, CLAUDE.md "Money and policies").
 *
 *  - Applying a request changes the booking's status through the transition
 *    table. A PENDING CustomerCharge is created only when the request was
 *    made by the customer AND the status saved when they asked
 *    (`statusAtRequest`) was at or after the setting `chargeFromStatus`
 *    (src/server/bookings/charges.ts). The amount comes from settings.
 *  - Staff cancellations and reschedules (bookingOps.ts) never create a charge.
 *  - Only an ADMIN can waive a charge, with a reason and a fresh 2FA code.
 */
import "server-only";

import { z } from "zod";

import { sanitizeText } from "@/lib/validation/text";

import type {
  BookingStatus,
  ChangeRequestType,
  ChargeStatus,
  ChargeType,
  TimeSlot,
} from "@/generated/prisma/enums";
import { formatReferenceCode } from "@/lib/utils/referenceCode";
import { dateOnlyToDb, dbDateToString } from "@/lib/utils/time";
import { type Actor, OPERATIONS_ROLES, requireRole } from "@/server/authz/actor";
import { authorize, authorizeOr404, SYSTEM } from "@/server/authz/can";
import { chargeForChangeRequest, type ChargeSettings } from "@/server/bookings/charges";
import {
  guardFailures,
  GUARD_MESSAGES,
  isFinal,
  RESCHEDULABLE,
} from "@/server/bookings/transitions";
import { isValidPreferredDate } from "@/server/bookings/workflowInputs";
import { db } from "@/server/db";
import { NotFoundError, parseInput, WorkflowError } from "@/server/errors";
import type { RequestContext } from "@/server/requestContext";

import { writeAudit } from "./audit";
import { addEvent, lockBooking, moveStatus, rescheduleLocked } from "./bookingOps";
import { assertFreshTotp } from "./mfa";
import { fieldError } from "./practitioners";
import { loadSettings } from "./settings";

const TIME_SLOTS = ["MORNING", "AFTERNOON", "EVENING"] as const;

export interface ChangeRequestInboxItemDTO {
  id: string;
  bookingId: string;
  reference: string;
  type: ChangeRequestType;
  initiatedBy: "CUSTOMER" | "SOMATRIX";
  statusAtRequest: BookingStatus;
  bookingStatus: BookingStatus;
  requestedNewDate: string | null;
  requestedNewTimeSlot: TimeSlot | null;
  /** The charge applying it would create (0 = none). */
  chargePaise: number;
  /** False once the booking is Completed, Cancelled or in progress: it can only be rejected. */
  canApply: boolean;
  createdAt: Date;
}

/** A request can be applied until the visit starts; after that it can only be rejected. */
function canApplyNow(_type: ChangeRequestType, status: BookingStatus): boolean {
  return !isFinal(status) && status !== "VISIT_IN_PROGRESS";
}

/** REPRESENTATIVE or ADMIN. Open requests, oldest first. */
export async function listChangeRequestInbox(actor: Actor): Promise<ChangeRequestInboxItemDTO[]> {
  requireRole(actor, OPERATIONS_ROLES);
  authorize(actor, "changeRequest.read", SYSTEM);
  const [rows, settings] = await Promise.all([
    db.changeRequest.findMany({
      where: { status: "OPEN" },
      orderBy: { createdAt: "asc" },
      take: 200,
      include: { booking: { select: { referenceCode: true, status: true } } },
    }),
    loadSettings(),
  ]);
  return rows.map((cr) => ({
    id: cr.id,
    bookingId: cr.bookingId,
    reference: formatReferenceCode(cr.booking.referenceCode),
    type: cr.type,
    initiatedBy: cr.initiatedBy,
    statusAtRequest: cr.statusAtRequest,
    bookingStatus: cr.booking.status,
    requestedNewDate: cr.requestedNewDate ? dbDateToString(cr.requestedNewDate) : null,
    requestedNewTimeSlot: cr.requestedNewTimeSlot,
    chargePaise: chargeForChangeRequest(cr, settings),
    canApply: canApplyNow(cr.type, cr.booking.status),
    createdAt: cr.createdAt,
  }));
}

const shortNote = z
  .string()
  .max(2000)
  .transform((s) => sanitizeText(s, { multiline: true }))
  .pipe(z.string().max(500))
  .optional()
  .default("");

export const handleSchema = z.strictObject({
  changeRequestId: z.uuid(),
  decision: z.enum(["APPLY", "REJECT"]),
  /** Optional replacement time agreed with the customer (rescheduling only). */
  newDate: z
    .string()
    .max(10)
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, { error: "Use a valid date." })
    .optional(),
  newTimeSlot: z
    .enum(TIME_SLOTS)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  note: shortNote,
});

function chargeTypeOf(t: ChangeRequestType): ChargeType {
  return t === "CANCEL" ? "CANCELLATION" : "RESCHEDULE";
}

/**
 * REPRESENTATIVE or ADMIN. Apply or reject one open change request. Returns
 * the charge created in paise (0 = none).
 */
export async function handleChangeRequest(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ chargePaise: number; message: string }> {
  requireRole(actor, OPERATIONS_ROLES);
  const data = parseInput(handleSchema, input);
  const settings: ChargeSettings = await loadSettings();
  const peek = await db.changeRequest.findUnique({
    where: { id: data.changeRequestId },
    select: { bookingId: true },
  });
  if (!peek) throw new NotFoundError();

  return db.$transaction(async (tx) => {
    const b = await lockBooking(tx, peek.bookingId);
    const resource = {
      type: "booking" as const,
      customerUserId: b.userId,
      assignedPractitionerUserId: b.assignedPractitioner?.userId ?? null,
    };
    authorizeOr404(actor, "booking.read.staff", resource);
    authorize(actor, "change.apply", resource);
    const cr = await tx.changeRequest.findUnique({ where: { id: data.changeRequestId } });
    if (!cr || cr.bookingId !== b.id) throw new NotFoundError();
    if (cr.status !== "OPEN") throw new WorkflowError("This request has already been handled.");

    const close = async (status: "APPLIED" | "REJECTED") => {
      const res = await tx.changeRequest.updateMany({
        where: { id: cr.id, status: "OPEN" },
        data: { status, handledByUserId: actor.userId, handledAt: now },
      });
      if (res.count !== 1) throw new WorkflowError("This request has already been handled.");
      await addEvent(
        tx,
        actor,
        b.id,
        {
          type: "CHANGE_REQUEST_HANDLED",
          metadata: { changeRequestId: cr.id, type: cr.type, decision: status },
          note: data.note,
        },
        now,
      );
    };

    if (data.decision === "REJECT") {
      await close("REJECTED");
      return { chargePaise: 0, message: "Request rejected. Let the customer know why." };
    }

    if (!canApplyNow(cr.type, b.status)) {
      throw new WorkflowError(
        "This request can no longer be applied because of the booking's status. Reject it instead.",
      );
    }

    const meta = { changeRequestId: cr.id };
    if (cr.type === "CANCEL") {
      await moveStatus(
        tx,
        actor,
        b,
        "CANCEL",
        { cancelledAt: now, cancelReason: "CUSTOMER_REQUEST", cancelledBy: cr.initiatedBy },
        now,
        { metadata: { ...meta, reason: "CUSTOMER_REQUEST" } },
      );
    } else {
      const date = data.newDate || (cr.requestedNewDate ? dbDateToString(cr.requestedNewDate) : "");
      const slot = data.newTimeSlot ?? cr.requestedNewTimeSlot ?? undefined;
      if (!isValidPreferredDate(date, now)) {
        throw fieldError(
          "newDate",
          "The requested date has passed or is too far ahead. Agree a new date with the customer and enter it here.",
        );
      }
      if (!slot) throw fieldError("newTimeSlot", "Choose a time of day.");
      const pin = await tx.coverageArea.findUnique({
        where: { pinCode: b.pinCode },
        select: { isActive: true },
      });
      const pinCovered = pin?.isActive === true;
      if (RESCHEDULABLE.includes(b.status)) {
        await rescheduleLocked(tx, actor, b, now, data.note, { date, slot }, pinCovered, meta);
      } else if (b.status === "RESCHEDULED") {
        const failures = guardFailures("PROPOSE_NEW_TIME", {
          status: b.status,
          serviceId: b.finalServiceId ?? b.requestedServiceId,
          pinCovered,
          practitionerShareConsentAt: b.practitionerShareConsentAt,
          assignedPractitionerId: b.assignedPractitionerId,
          quotedFeePaise: b.quotedFeePaise,
          arrivalWindowStart: b.arrivalWindowStart,
          arrivalWindowEnd: b.arrivalWindowEnd,
          customerAcceptedAt: b.customerAcceptedAt,
          customerAcceptedPractitionerId: b.customerAcceptedPractitionerId,
        });
        if (failures.length) {
          throw new WorkflowError(
            "This step cannot be done yet.",
            failures.map((c) => GUARD_MESSAGES[c]),
          );
        }
        await moveStatus(
          tx,
          actor,
          b,
          "PROPOSE_NEW_TIME",
          { preferredDate: dateOnlyToDb(date), preferredTimeSlot: slot },
          now,
          { metadata: meta },
        );
      } else {
        // Before availability is checked there is no status to change: only the preferred time.
        await tx.booking.update({
          where: { id: b.id },
          data: { preferredDate: dateOnlyToDb(date), preferredTimeSlot: slot },
        });
      }
    }
    await close("APPLIED");

    const chargePaise = chargeForChangeRequest(cr, settings);
    if (chargePaise > 0) {
      const charge = await tx.customerCharge.create({
        data: {
          bookingId: b.id,
          changeRequestId: cr.id,
          type: chargeTypeOf(cr.type),
          amountPaise: chargePaise,
          status: "PENDING",
          createdAt: now,
        },
        select: { id: true },
      });
      await addEvent(
        tx,
        actor,
        b.id,
        {
          type: "CHARGE_CREATED",
          metadata: { chargeId: charge.id, type: chargeTypeOf(cr.type), amountPaise: chargePaise },
        },
        now,
      );
    }
    await writeAudit(tx, actor, {
      action: "changeRequest.apply",
      targetType: "ChangeRequest",
      targetId: cr.id,
      metadata: { type: cr.type, chargePaise },
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
    return {
      chargePaise,
      message:
        chargePaise > 0
          ? "Request applied. A charge was recorded as pending, as the rules say."
          : "Request applied. No charge applies.",
    };
  });
}

// ------------------------------------------------------------------ charges

export interface ChargeDTO {
  id: string;
  bookingId: string;
  reference: string;
  type: ChargeType;
  amountPaise: number;
  status: ChargeStatus;
  createdAt: Date;
}

/** ADMIN only. Pending charges, oldest first. */
export async function listPendingCharges(actor: Actor): Promise<ChargeDTO[]> {
  authorize(actor, "charge.read", SYSTEM);
  const rows = await db.customerCharge.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 500,
    include: { booking: { select: { referenceCode: true } } },
  });
  return rows.map((c) => ({
    id: c.id,
    bookingId: c.bookingId,
    reference: formatReferenceCode(c.booking.referenceCode),
    type: c.type,
    amountPaise: c.amountPaise,
    status: c.status,
    createdAt: c.createdAt,
  }));
}

export const waiveSchema = z.strictObject({
  chargeId: z.uuid(),
  reason: z
    .string()
    .max(2000)
    .transform((s) => sanitizeText(s, { multiline: true }))
    .pipe(
      z
        .string()
        .min(3, { error: "Give a short reason." })
        .max(300, { error: "Keep the reason under 300 characters." }),
    ),
  totpCode: z.string().max(20),
});

/** ADMIN only, with a reason and a fresh 2FA code. A REPRESENTATIVE is always refused. */
export async function waiveCharge(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  requireRole(actor, ["ADMIN"]);
  const data = parseInput(waiveSchema, input);
  const charge = await db.customerCharge.findUnique({
    where: { id: data.chargeId },
    include: {
      booking: { select: { userId: true, assignedPractitioner: { select: { userId: true } } } },
    },
  });
  if (!charge) throw new NotFoundError();
  authorize(actor, "charge.waive", {
    type: "booking",
    customerUserId: charge.booking.userId,
    assignedPractitionerUserId: charge.booking.assignedPractitioner?.userId ?? null,
  });
  await assertFreshTotp(actor, data.totpCode, ctx, now);
  await db.$transaction(async (tx) => {
    const res = await tx.customerCharge.updateMany({
      where: { id: charge.id, status: "PENDING" },
      data: {
        status: "WAIVED",
        waiverReason: data.reason,
        waivedByUserId: actor.userId,
        waivedAt: now,
      },
    });
    if (res.count !== 1) throw new WorkflowError("Only a pending charge can be waived.");
    await addEvent(
      tx,
      actor,
      charge.bookingId,
      { type: "CHARGE_WAIVED", metadata: { chargeId: charge.id } },
      now,
    );
    await writeAudit(tx, actor, {
      action: "charge.waive",
      targetType: "CustomerCharge",
      targetId: charge.id,
      metadata: { amountPaise: charge.amountPaise },
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
  });
}
