/**
 * Practitioner portal: one visit, starting and completing it, raising an
 * issue and visit notes (Part 8). PRACTITIONER only, except the ADMIN read of
 * visit notes.
 *
 * Every function: authenticate (the Actor comes from the session) -> find the
 * practitioner's own VERIFIED profile -> load the booking ONLY if it is
 * assigned to that profile and sharing consent is recorded (otherwise 404,
 * so a practitioner cannot even learn that another booking exists) ->
 * authorize with `can` -> validate with a strict schema -> act.
 *
 * Status changes go through the one transition table (START_VISIT,
 * COMPLETE_VISIT) via `moveStatus`, inside a transaction that locks the
 * booking row, and write BookingEvents. Outcome reasons and visit notes are
 * encrypted. DTOs never carry ciphertext.
 */
import "server-only";

import { z } from "zod";

import type {
  BookingStatus,
  PaymentMethod,
  PractitionerIssueKind,
  VisitOutcome,
} from "@/generated/prisma/enums";
import { fieldCipher } from "@/lib/security/fieldCipher";
import { type Actor, requireRole, type UserActor } from "@/server/authz/actor";
import { authorizeOr404, type BookingResource, can } from "@/server/authz/can";
import { practitionerAccess } from "@/server/authz/visibility";
import { GUARD_MESSAGES, type GuardFacts, guardFailures } from "@/server/bookings/transitions";
import {
  checkTime,
  completeLimit,
  completeVisitSchema,
  ISSUE_NOTE_MAX,
  planCompletion,
  plainText,
  startLimit,
  startVisitSchema,
  type TimeLimit,
  VISIT_FLOW_MESSAGES,
  VISIT_NOTE_MAX,
} from "@/server/bookings/visitFlow";
import { db, type Tx } from "@/server/db";
import type { PractitionerBookingSummaryDTO } from "@/server/dto/booking";
import { NotFoundError, parseInput, ValidationError, WorkflowError } from "@/server/errors";
import { features } from "@/server/features";
import type { RequestContext } from "@/server/requestContext";
import { isExcludedServiceText } from "@/server/services/serviceGuard";

import { writeAudit } from "./audit";
import { addEvent, lockBooking, moveStatus, OUTCOME_NOTE_CONTEXT } from "./bookingOps";
import { getBookingForPractitioner, verifiedPractitionerIdFor } from "./bookings";
import { loadSettings } from "./settings";

export const VISIT_NOTE_CONTEXT = "VisitNote.content";
const ISSUE_NOTE_CONTEXT = "StaffTask.note";
/** A practitioner may have at most this many open issues on one visit. */
export const MAX_OPEN_ISSUES_PER_VISIT = 5;

// ------------------------------------------------------------------ DTOs

export interface VisitActionWindowDTO {
  /** True when the action can be done right now. */
  allowed: boolean;
  opensAt: Date;
  closesAt: Date;
  /** Why it cannot be done now (plain language). */
  reason: string | null;
}

export interface VisitPaymentDTO {
  collected: boolean;
  amountPaise: number;
  method: PaymentMethod | null;
  collectedAt: Date | null;
  note: string | null;
  noPaymentReason: string | null;
}

export interface VisitNoteDTO {
  id: string;
  content: string;
  createdAt: Date;
}

export interface PractitionerVisitDTO extends PractitionerBookingSummaryDTO {
  /** The fee quoted for THIS visit (from Confirmed), so the practitioner knows what to collect. */
  quotedFeePaise: number | null;
  visitStartedAt: Date | null;
  completedAt: Date | null;
  start: VisitActionWindowDTO | null;
  complete: VisitActionWindowDTO | null;
  /** Services this practitioner is approved for, offered when completing. */
  approvedServices: { id: string; name: string }[];
  outcome: VisitOutcome | null;
  /** Only inside the visibility window (it may mention health). */
  outcomeReason: string | null;
  deliveredServiceName: string | null;
  payment: VisitPaymentDTO | null;
  /** Null when VISIT_NOTES_ENABLED is off (the feature is hidden). */
  notes: VisitNoteDTO[] | null;
  canAddNote: boolean;
  /** Issues this practitioner raised on this visit that are still open. */
  openIssues: { kind: PractitionerIssueKind | null; createdAt: Date }[];
}

// ------------------------------------------------------------------ helpers

const visitSelect = {
  id: true,
  userId: true,
  status: true,
  requestedServiceId: true,
  finalServiceId: true,
  assignedPractitionerId: true,
  assignedPractitioner: { select: { userId: true } },
  practitionerShareConsentAt: true,
  quotedFeePaise: true,
  arrivalWindowStart: true,
  arrivalWindowEnd: true,
  customerAcceptedAt: true,
  customerAcceptedPractitionerId: true,
  visitStartedAt: true,
  completedAt: true,
  visitOutcome: true,
  visitOutcomeNoteEnc: true,
  deliveredService: { select: { name: true } },
  payment: {
    select: {
      amountPaise: true,
      method: true,
      collectedAt: true,
      note: true,
      noPaymentReason: true,
    },
  },
} as const;

type VisitRow = NonNullable<Awaited<ReturnType<typeof findAssigned>>>;

/** The booking, only when assigned to this practitioner with sharing consent recorded. */
async function findAssigned(
  client: Pick<Tx, "booking">,
  practitionerId: string,
  bookingId: string,
) {
  return client.booking.findFirst({
    where: {
      id: bookingId,
      assignedPractitionerId: practitionerId,
      practitionerShareConsentAt: { not: null },
    },
    select: visitSelect,
  });
}

function resourceOf(
  b: Pick<VisitRow, "userId" | "assignedPractitioner">,
  extra: Partial<BookingResource> = {},
): BookingResource {
  return {
    type: "booking",
    customerUserId: b.userId,
    assignedPractitionerUserId: b.assignedPractitioner?.userId ?? null,
    ...extra,
  };
}

function guardFactsOf(b: VisitRow): GuardFacts {
  return {
    status: b.status,
    serviceId: b.finalServiceId ?? b.requestedServiceId,
    pinCovered: true,
    practitionerShareConsentAt: b.practitionerShareConsentAt,
    assignedPractitionerId: b.assignedPractitionerId,
    quotedFeePaise: b.quotedFeePaise,
    arrivalWindowStart: b.arrivalWindowStart,
    arrivalWindowEnd: b.arrivalWindowEnd,
    customerAcceptedAt: b.customerAcceptedAt,
    customerAcceptedPractitionerId: b.customerAcceptedPractitionerId,
  };
}

function throwGuards(action: "START_VISIT" | "COMPLETE_VISIT", b: VisitRow): void {
  const failures = guardFailures(action, guardFactsOf(b));
  if (failures.length > 0) {
    throw new WorkflowError(
      "This step is not possible now.",
      failures.map((c) => GUARD_MESSAGES[c]),
    );
  }
}

/** Services the practitioner is approved for now (not revoked, active, never wet cupping). */
async function approvedServicesFor(
  client: Pick<Tx, "serviceApproval">,
  practitionerId: string,
): Promise<{ id: string; name: string }[]> {
  const rows = await client.serviceApproval.findMany({
    where: { practitionerId, revokedAt: null, service: { isActive: true } },
    select: { service: { select: { id: true, name: true, slug: true } } },
    orderBy: { approvedAt: "asc" },
  });
  return rows
    .map((r) => r.service)
    .filter((s) => !isExcludedServiceText(s.name) && !isExcludedServiceText(s.slug))
    .map((s) => ({ id: s.id, name: s.name }));
}

function windowDTO(
  limit: TimeLimit,
  now: Date,
  messages: { early: string; late: string },
): VisitActionWindowDTO {
  const check = checkTime(limit, now);
  return {
    allowed: check === "OK",
    opensAt: limit.opensAt,
    closesAt: limit.closesAt,
    reason: check === "TOO_EARLY" ? messages.early : check === "TOO_LATE" ? messages.late : null,
  };
}

function ensureUuid(input: unknown): string {
  const id = z.uuid().safeParse(input);
  if (!id.success) throw new NotFoundError();
  return id.data;
}

async function loadOwnLocked(tx: Tx, practitionerId: string, bookingId: string) {
  // Check assignment before taking the row lock, so a foreign id never locks anything.
  if (!(await findAssigned(tx, practitionerId, bookingId))) throw new NotFoundError();
  await lockBooking(tx, bookingId);
  const b = await findAssigned(tx, practitionerId, bookingId);
  if (!b) throw new NotFoundError();
  return b;
}

// ------------------------------------------------------------------ read

/**
 * PRACTITIONER only. One assigned visit, or null (not assigned, no consent,
 * not found). Customer details only inside the visibility window; opening
 * them is audit-logged.
 */
export async function getVisitForPractitioner(
  actor: Actor,
  bookingIdInput: unknown,
  now: Date = new Date(),
): Promise<PractitionerVisitDTO | null> {
  const practitionerId = await verifiedPractitionerIdFor(actor);
  const id = z.uuid().safeParse(bookingIdInput);
  if (!id.success) return null;
  const summary = await getBookingForPractitioner(actor, id.data, now);
  if (!summary) return null;
  const b = await findAssigned(db, practitionerId, id.data);
  if (!b) return null;
  const settings = await loadSettings();
  const access = practitionerAccess(b, settings, now);
  const notesOn = features.visitNotesEnabled();
  const resource = resourceOf(b, { practitionerAccess: access, visitNotesEnabled: notesOn });
  const full = access === "FULL";

  let start: VisitActionWindowDTO | null = null;
  let complete: VisitActionWindowDTO | null = null;
  if (b.arrivalWindowStart && b.arrivalWindowEnd) {
    const w = { start: b.arrivalWindowStart, end: b.arrivalWindowEnd };
    if (b.status === "CONFIRMED") {
      start = windowDTO(startLimit(w, settings), now, {
        early: VISIT_FLOW_MESSAGES.START_TOO_EARLY,
        late: VISIT_FLOW_MESSAGES.START_TOO_LATE,
      });
    }
    if (b.status === "VISIT_IN_PROGRESS" && b.visitStartedAt) {
      complete = windowDTO(completeLimit(w, b.visitStartedAt, settings), now, {
        early: VISIT_FLOW_MESSAGES.COMPLETE_TOO_EARLY,
        late: VISIT_FLOW_MESSAGES.COMPLETE_TOO_LATE,
      });
    }
  }

  const showFee: readonly BookingStatus[] = ["CONFIRMED", "VISIT_IN_PROGRESS", "COMPLETED"];
  const [approvedServices, notes, issues] = await Promise.all([
    complete ? approvedServicesFor(db, practitionerId) : Promise.resolve([]),
    notesOn && full && can(actor, "visitNote.readOwn", resource)
      ? db.visitNote.findMany({
          where: { bookingId: b.id, authorId: (actor as UserActor).userId },
          orderBy: { createdAt: "asc" },
          select: { id: true, contentEnc: true, createdAt: true },
        })
      : Promise.resolve(null),
    db.staffTask.findMany({
      where: {
        bookingId: b.id,
        raisedByUserId: (actor as UserActor).userId,
        type: "PRACTITIONER_ISSUE",
        status: "OPEN",
      },
      orderBy: { createdAt: "asc" },
      select: { issueKind: true, createdAt: true },
    }),
  ]);

  return {
    ...summary,
    quotedFeePaise: showFee.includes(b.status) ? b.quotedFeePaise : null,
    visitStartedAt: b.visitStartedAt,
    completedAt: b.completedAt,
    start,
    complete,
    approvedServices,
    outcome: b.visitOutcome,
    outcomeReason:
      full && b.visitOutcomeNoteEnc
        ? fieldCipher.decryptOptional(b.visitOutcomeNoteEnc, OUTCOME_NOTE_CONTEXT)
        : null,
    deliveredServiceName: b.deliveredService?.name ?? null,
    payment: b.payment
      ? {
          collected: b.payment.amountPaise > 0,
          amountPaise: b.payment.amountPaise,
          method: b.payment.method,
          collectedAt: b.payment.collectedAt,
          note: b.payment.note,
          noPaymentReason: b.payment.noPaymentReason,
        }
      : null,
    notes: notesOn
      ? (notes ?? []).map((n) => ({
          id: n.id,
          content: fieldCipher.decrypt(n.contentEnc, VISIT_NOTE_CONTEXT),
          createdAt: n.createdAt,
        }))
      : null,
    canAddNote:
      notesOn &&
      full &&
      (b.status === "VISIT_IN_PROGRESS" || b.status === "COMPLETED") &&
      can(actor, "visitNote.write", resource),
    openIssues: issues.map((i) => ({ kind: i.issueKind, createdAt: i.createdAt })),
  };
}

// ------------------------------------------------------------------ start

/**
 * PRACTITIONER only: CONFIRMED -> VISIT_IN_PROGRESS, for the assigned
 * practitioner, inside the start time limit, after the suitability tick. The
 * practitioner must still be approved for the booking's service.
 */
export async function startVisit(
  actor: Actor,
  bookingIdInput: unknown,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ message: string }> {
  const practitionerId = await verifiedPractitionerIdFor(actor);
  requireRole(actor, ["PRACTITIONER"]);
  const bookingId = ensureUuid(bookingIdInput);
  const settings = await loadSettings();

  return db.$transaction(async (tx) => {
    const b = await loadOwnLocked(tx, practitionerId, bookingId);
    authorizeOr404(actor, "visit.start", resourceOf(b));
    parseInput(startVisitSchema, input);
    throwGuards("START_VISIT", b);
    const check = checkTime(
      startLimit({ start: b.arrivalWindowStart!, end: b.arrivalWindowEnd! }, settings),
      now,
    );
    if (check === "TOO_EARLY") throw new WorkflowError(VISIT_FLOW_MESSAGES.START_TOO_EARLY);
    if (check === "TOO_LATE") throw new WorkflowError(VISIT_FLOW_MESSAGES.START_TOO_LATE);
    const serviceId = b.finalServiceId ?? b.requestedServiceId;
    const approved = await approvedServicesFor(tx, practitionerId);
    if (!serviceId || !approved.some((s) => s.id === serviceId)) {
      throw new WorkflowError(VISIT_FLOW_MESSAGES.NO_LONGER_APPROVED);
    }
    await moveStatus(tx, actor, b, "START_VISIT", { visitStartedAt: now }, now, {
      metadata: { suitabilityConfirmed: true },
    });
    await writeAudit(tx, actor, {
      action: "visit.start",
      targetType: "Booking",
      targetId: b.id,
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
    return { message: "Visit started." };
  });
}

// ------------------------------------------------------------------ complete

/**
 * PRACTITIONER only: VISIT_IN_PROGRESS -> COMPLETED with the outcome, the
 * delivered service (one they are approved for), the payment record and,
 * when enabled, a visit note. All in one transaction.
 */
export async function completeVisit(
  actor: Actor,
  bookingIdInput: unknown,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ message: string }> {
  const practitionerId = await verifiedPractitionerIdFor(actor);
  requireRole(actor, ["PRACTITIONER"]);
  const bookingId = ensureUuid(bookingIdInput);
  const settings = await loadSettings();
  const notesOn = features.visitNotesEnabled();

  return db.$transaction(async (tx) => {
    const b = await loadOwnLocked(tx, practitionerId, bookingId);
    const resource = resourceOf(b, { visitNotesEnabled: notesOn });
    authorizeOr404(actor, "visit.complete", resource);
    authorizeOr404(actor, "visit.recordPayment", resource);
    const data = parseInput(completeVisitSchema, input);
    throwGuards("COMPLETE_VISIT", b);
    if (!b.visitStartedAt || !b.arrivalWindowEnd) {
      throw new WorkflowError(VISIT_FLOW_MESSAGES.COMPLETE_TOO_EARLY);
    }
    const check = checkTime(
      completeLimit({ end: b.arrivalWindowEnd }, b.visitStartedAt, settings),
      now,
    );
    if (check === "TOO_EARLY") throw new WorkflowError(VISIT_FLOW_MESSAGES.COMPLETE_TOO_EARLY);
    if (check === "TOO_LATE") throw new WorkflowError(VISIT_FLOW_MESSAGES.COMPLETE_TOO_LATE);

    const approved = await approvedServicesFor(tx, practitionerId);
    const result = planCompletion(data, {
      approvedServiceIds: approved.map((s) => s.id),
      visitStartedAt: b.visitStartedAt,
      now,
      visitNotesEnabled: notesOn && can(actor, "visitNote.write", resource),
    });
    if (!result.ok) {
      throw new ValidationError(
        new z.ZodError(
          result.errors.map((e) => ({
            code: "custom" as const,
            path: [e.field],
            message: e.message,
            input: undefined,
          })),
        ),
      );
    }
    const plan = result.plan;

    await moveStatus(
      tx,
      actor,
      b,
      "COMPLETE_VISIT",
      {
        completedAt: now,
        visitOutcome: plan.outcome,
        visitOutcomeNoteEnc: plan.reason
          ? fieldCipher.encrypt(plan.reason, OUTCOME_NOTE_CONTEXT)
          : null,
        deliveredServiceId: plan.deliveredServiceId,
      },
      now,
      { metadata: { outcome: plan.outcome, deliveredServiceId: plan.deliveredServiceId } },
    );

    const p = plan.payment;
    await tx.visitPayment.create({
      data: p.collected
        ? {
            bookingId: b.id,
            amountPaise: p.amountPaise,
            method: p.method,
            collectedAt: p.collectedAt,
            note: p.note,
            recordedByUserId: actor.userId,
          }
        : {
            bookingId: b.id,
            amountPaise: 0,
            noPaymentReason: p.reason,
            recordedByUserId: actor.userId,
          },
    });
    await addEvent(
      tx,
      actor,
      b.id,
      {
        type: "PAYMENT_RECORDED",
        metadata: p.collected
          ? { collected: true, amountPaise: p.amountPaise, method: p.method }
          : { collected: false },
      },
      now,
    );
    if (plan.visitNote) {
      await tx.visitNote.create({
        data: {
          bookingId: b.id,
          authorId: actor.userId,
          contentEnc: fieldCipher.encrypt(plan.visitNote, VISIT_NOTE_CONTEXT),
          createdAt: now,
        },
      });
    }
    await writeAudit(tx, actor, {
      action: "visit.complete",
      targetType: "Booking",
      targetId: b.id,
      metadata: { outcome: plan.outcome, paymentCollected: p.collected },
      requestId: ctx.requestId,
      ipHash: ctx.ipHash,
    });
    return { message: "Visit completed. Thank you." };
  });
}

// ------------------------------------------------------------------ raise an issue

export const issueSchema = z.strictObject({
  kind: z.enum(["CANNOT_ATTEND", "ADDRESS_PROBLEM", "SAFETY_CONCERN"], {
    error: "Choose what the issue is about.",
  }),
  note: plainText(ISSUE_NOTE_MAX, `Keep the note under ${ISSUE_NOTE_MAX} characters.`).pipe(
    z.string().min(3, { error: "Describe the issue in a few words." }),
  ),
});

/**
 * PRACTITIONER only. Creates a PRACTITIONER_ISSUE StaffTask for operations.
 * It never changes the booking's status.
 */
export async function raiseVisitIssue(
  actor: Actor,
  bookingIdInput: unknown,
  input: unknown,
  ctx: RequestContext,
): Promise<{ message: string }> {
  const practitionerId = await verifiedPractitionerIdFor(actor);
  requireRole(actor, ["PRACTITIONER"]);
  const bookingId = ensureUuid(bookingIdInput);
  const b = await findAssigned(db, practitionerId, bookingId);
  if (!b) throw new NotFoundError();
  authorizeOr404(actor, "visit.raiseIssue", resourceOf(b));
  const data = parseInput(issueSchema, input);
  const open = await db.staffTask.count({
    where: { bookingId: b.id, raisedByUserId: actor.userId, status: "OPEN" },
  });
  if (open >= MAX_OPEN_ISSUES_PER_VISIT) {
    throw new WorkflowError(
      "You already have several open issues on this visit. The SOMATRIX team will contact you.",
    );
  }
  const task = await db.staffTask.create({
    data: {
      type: "PRACTITIONER_ISSUE",
      issueKind: data.kind,
      bookingId: b.id,
      raisedByUserId: actor.userId,
      noteEnc: fieldCipher.encrypt(data.note, ISSUE_NOTE_CONTEXT),
    },
    select: { id: true },
  });
  await writeAudit(db, actor, {
    action: "staffTask.create",
    targetType: "StaffTask",
    targetId: task.id,
    metadata: { type: "PRACTITIONER_ISSUE", issueKind: data.kind, bookingId: b.id },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  return { message: "Issue sent to the SOMATRIX team. They will contact you." };
}

// ------------------------------------------------------------------ visit notes

export const noteSchema = z.strictObject({
  note: plainText(VISIT_NOTE_MAX, `Keep the note under ${VISIT_NOTE_MAX} characters.`).pipe(
    z.string().min(3, { error: "Write a short note." }),
  ),
});

/**
 * PRACTITIONER only, and only when VISIT_NOTES_ENABLED is on (404 otherwise).
 * A short plain-text note on a visit in progress or completed, inside the
 * visibility window. Stored encrypted.
 */
export async function addVisitNote(
  actor: Actor,
  bookingIdInput: unknown,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<{ message: string }> {
  if (!features.visitNotesEnabled()) throw new NotFoundError();
  const practitionerId = await verifiedPractitionerIdFor(actor);
  requireRole(actor, ["PRACTITIONER"]);
  const bookingId = ensureUuid(bookingIdInput);
  const b = await findAssigned(db, practitionerId, bookingId);
  if (!b) throw new NotFoundError();
  const access = practitionerAccess(b, await loadSettings(), now);
  authorizeOr404(
    actor,
    "visitNote.write",
    resourceOf(b, { practitionerAccess: access, visitNotesEnabled: true }),
  );
  if (access !== "FULL" || (b.status !== "VISIT_IN_PROGRESS" && b.status !== "COMPLETED")) {
    throw new WorkflowError("Notes can be added during the visit and for a short time after it.");
  }
  const data = parseInput(noteSchema, input);
  const created = await db.visitNote.create({
    data: {
      bookingId: b.id,
      authorId: actor.userId,
      contentEnc: fieldCipher.encrypt(data.note, VISIT_NOTE_CONTEXT),
      createdAt: now,
    },
    select: { id: true },
  });
  await writeAudit(db, actor, {
    action: "visitNote.create",
    targetType: "VisitNote",
    targetId: created.id,
    metadata: { bookingId: b.id },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  return { message: "Note saved." };
}

export interface AdminVisitNoteDTO {
  id: string;
  authorName: string | null;
  content: string;
  createdAt: Date;
}

/**
 * ADMIN only, and only when VISIT_NOTES_ENABLED is on (404 otherwise). Every
 * call writes `booking.view_visit_notes` to the audit log.
 */
export async function listVisitNotesForAdmin(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
): Promise<AdminVisitNoteDTO[]> {
  if (!features.visitNotesEnabled()) throw new NotFoundError();
  requireRole(actor, ["ADMIN"]);
  const { bookingId } = parseInput(z.strictObject({ bookingId: z.uuid() }), input);
  const b = await db.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, userId: true, assignedPractitioner: { select: { userId: true } } },
  });
  if (!b) throw new NotFoundError();
  authorizeOr404(actor, "visitNote.readAdmin", resourceOf(b, { visitNotesEnabled: true }));
  const rows = await db.visitNote.findMany({
    where: { bookingId: b.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, authorId: true, contentEnc: true, createdAt: true },
  });
  const authors = await db.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.authorId))] } },
    select: { id: true, name: true },
  });
  const names = new Map(authors.map((u) => [u.id, u.name]));
  await writeAudit(db, actor, {
    action: "booking.view_visit_notes",
    targetType: "Booking",
    targetId: b.id,
    metadata: { count: rows.length },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  return rows.map((r) => ({
    id: r.id,
    authorName: names.get(r.authorId) ?? null,
    content: fieldCipher.decrypt(r.contentEnc, VISIT_NOTE_CONTEXT),
    createdAt: r.createdAt,
  }));
}
