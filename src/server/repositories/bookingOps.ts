/**
 * Operations panel: the request queue, the staff view of one request and the
 * status workflow (Part 7). REPRESENTATIVE and ADMIN only.
 *
 * Every function: authenticate (the Actor comes from the session) ->
 * authorize with `can` -> validate with a strict schema -> act. Every
 * workflow step runs in ONE transaction that locks the booking row, checks
 * the transition table and guards (src/server/bookings/transitions.ts),
 * writes the change and a BookingEvent. Short staff notes are encrypted.
 *
 * Opening a request writes `booking.view_details`. The address and the mobile
 * number are not in that view: each is revealed by its own call, which
 * writes `booking.view_address` or `booking.view_mobile` (CLAUDE.md security
 * rule 12).
 */
import "server-only";

import { z } from "zod";

import { plainText, sanitizeText } from "@/lib/validation/text";

import type { Prisma } from "@/generated/prisma/client";
import type {
  BookingEventType,
  BookingStatus,
  CancelReason,
  CommChannel,
  CommDirection,
  PaymentMethod,
  TimeSlot,
  VisitOutcome,
} from "@/generated/prisma/enums";
import { fieldCipher } from "@/lib/security/fieldCipher";
import { formatReferenceCode } from "@/lib/utils/referenceCode";
import { dateOnlyToDb, dbDateToString } from "@/lib/utils/time";
import { pinCode as pinCodeSchema } from "@/lib/validation/common";
import { type Actor, requireRole, OPERATIONS_ROLES, type UserActor } from "@/server/authz/actor";
import { type Action, authorize, authorizeOr404, type BookingResource } from "@/server/authz/can";
import {
  type AvailableAction,
  availableActions,
  findTransition,
  GUARD_MESSAGES,
  type GuardFacts,
  guardFailures,
  isFinal,
  RESCHEDULABLE,
  type StatusAction,
  type WorkflowAction,
} from "@/server/bookings/transitions";
import {
  checkFeeAgainstGuidance,
  type FeeCheck,
  isValidPreferredDate,
  parseArrivalWindow,
  rupeesToPaise,
} from "@/server/bookings/workflowInputs";
import { db, type Tx } from "@/server/db";
import { NotFoundError, parseInput, WorkflowError } from "@/server/errors";
import { PRIVACY_NOTICE_VERSION } from "@/server/policies";
import type { RequestContext } from "@/server/requestContext";
import { isExcludedServiceText } from "@/server/services/serviceGuard";

import { writeAudit } from "./audit";
import { BOOKING_ENC } from "./bookings";
import { eligibilityInTransaction } from "./eligibility";
import { fieldError } from "./practitioners";
import { publicServiceWhere } from "./services";

export const EVENT_NOTE_CONTEXT = "BookingEvent.note";
/** Part 8: the practitioner's outcome reason (shared with src/server/repositories/visits.ts). */
export const OUTCOME_NOTE_CONTEXT = "Booking.visitOutcomeNote";
export const COMM_NOTE_CONTEXT = "CommunicationLog.note";
export const NOTE_MAX = 500;

/** Shown when the retention job or a deletion request has removed the details (Part 9). */
const DETAILS_REMOVED = "These details were removed under the data retention or deletion rules.";

const OPEN_STATUSES: readonly BookingStatus[] = [
  "REQUEST_RECEIVED",
  "AWAITING_CUSTOMER_CALL",
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "VISIT_IN_PROGRESS",
  "RESCHEDULED",
];

const STATUSES = [...OPEN_STATUSES, "COMPLETED", "CANCELLED"] as const;
const TIME_SLOTS = ["MORNING", "AFTERNOON", "EVENING"] as const;
const CANCEL_REASONS = [
  "CUSTOMER_REQUEST",
  "OUT_OF_AREA",
  "NO_PRACTITIONER",
  "UNREACHABLE",
  "SPAM_OR_INVALID",
  "NOT_SUITABLE",
  "OTHER",
] as const;

/** A booking resource for policy checks that do not depend on ownership (staff actions). */
function staffResource(b: { userId: string | null; assignedPractitionerUserId?: string | null }) {
  return {
    type: "booking",
    customerUserId: b.userId,
    assignedPractitionerUserId: b.assignedPractitionerUserId ?? null,
  } satisfies BookingResource;
}

const ANY_BOOKING: BookingResource = Object.freeze({
  type: "booking",
  customerUserId: null,
  assignedPractitionerUserId: null,
});

/** Plain text: trimmed, control characters removed. */
const note = (max = NOTE_MAX) =>
  z
    .string()
    .max(max * 4, { error: `Keep the note under ${max} characters.` })
    .transform((s) => sanitizeText(s, { multiline: true }))
    .pipe(z.string().max(max, { error: `Keep the note under ${max} characters.` }));
const optionalNote = note().optional().default("");

function encryptNote(text: string, context: string): string | null {
  return text ? fieldCipher.encrypt(text, context) : null;
}

function decryptNote(enc: string | null, context: string): string | null {
  return enc ? fieldCipher.decryptOptional(enc, context) : null;
}

// ------------------------------------------------------------------ queue

export const QUEUE_FLAGS = ["duplicate", "urgent", "notOffered"] as const;

export const queueFilterSchema = z.strictObject({
  status: z.enum(STATUSES).optional(),
  serviceId: z.uuid().optional(),
  /** A pin code (6 digits) or part of a locality name. */
  area: plainText(60).optional(),
  flag: z.enum(QUEUE_FLAGS).optional(),
});

export type QueueFilters = z.input<typeof queueFilterSchema>;

export interface QueueItemDTO {
  id: string;
  reference: string;
  status: BookingStatus;
  serviceName: string | null;
  concernLabel: string | null;
  locality: string;
  pinCode: string;
  preferredDate: string;
  preferredTimeSlot: TimeSlot;
  possibleDuplicate: boolean;
  possibleUrgent: boolean;
  serviceNotOffered: boolean;
  openChangeRequests: number;
  createdAt: Date;
}

/** Turns query-string values into filters, dropping anything that does not validate. */
export function parseQueueFilters(
  raw: Record<string, string | string[] | undefined>,
): QueueFilters {
  const pick = (k: string) => {
    const v = raw[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s && s.length > 0 ? s : undefined;
  };
  const candidate = {
    status: pick("status"),
    serviceId: pick("serviceId"),
    area: pick("area"),
    flag: pick("flag"),
  };
  const out: QueueFilters = {};
  for (const [k, v] of Object.entries(candidate)) {
    if (v === undefined) continue;
    const one = queueFilterSchema.safeParse({ [k]: v });
    if (one.success) Object.assign(out, one.data);
  }
  return out;
}

/**
 * REPRESENTATIVE or ADMIN. Requests oldest first. Without a status filter,
 * only open requests (not Completed or Cancelled). No contact details.
 */
export async function listRequestQueue(
  actor: Actor,
  filters: unknown = {},
): Promise<QueueItemDTO[]> {
  requireRole(actor, OPERATIONS_ROLES);
  authorize(actor, "booking.read.staff", ANY_BOOKING);
  const f = parseInput(queueFilterSchema, filters);
  const where: Prisma.BookingWhereInput = {
    status: f.status ? f.status : { in: [...OPEN_STATUSES] },
  };
  if (f.serviceId) {
    where.OR = [
      { finalServiceId: f.serviceId },
      { finalServiceId: null, requestedServiceId: f.serviceId },
    ];
  }
  if (f.area) {
    const pin = pinCodeSchema.safeParse(f.area);
    if (pin.success) where.pinCode = pin.data;
    else where.locality = { contains: f.area, mode: "insensitive" };
  }
  if (f.flag === "duplicate") where.possibleDuplicate = true;
  if (f.flag === "urgent") where.possibleUrgent = true;
  if (f.flag === "notOffered") where.serviceNotOffered = true;

  const rows = await db.booking.findMany({
    where,
    orderBy: { createdAt: "asc" },
    take: 200,
    select: {
      id: true,
      referenceCode: true,
      status: true,
      requestedService: { select: { name: true } },
      finalService: { select: { name: true } },
      concern: { select: { label: true } },
      locality: true,
      pinCode: true,
      preferredDate: true,
      preferredTimeSlot: true,
      possibleDuplicate: true,
      possibleUrgent: true,
      serviceNotOffered: true,
      createdAt: true,
      _count: { select: { changeRequests: { where: { status: "OPEN" } } } },
    },
  });
  return rows.map((b) => ({
    id: b.id,
    reference: formatReferenceCode(b.referenceCode),
    status: b.status,
    serviceName: b.finalService?.name ?? b.requestedService?.name ?? null,
    concernLabel: b.concern?.label ?? null,
    locality: b.locality,
    pinCode: b.pinCode,
    preferredDate: dbDateToString(b.preferredDate),
    preferredTimeSlot: b.preferredTimeSlot,
    possibleDuplicate: b.possibleDuplicate,
    possibleUrgent: b.possibleUrgent,
    serviceNotOffered: b.serviceNotOffered,
    openChangeRequests: b._count.changeRequests,
    createdAt: b.createdAt,
  }));
}

// ------------------------------------------------------------------ one request

export interface StaffEventDTO {
  type: BookingEventType;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus | null;
  actorRole: string;
  actorName: string | null;
  note: string | null;
  at: Date;
}

export interface StaffCommunicationDTO {
  channel: CommChannel;
  direction: CommDirection;
  note: string | null;
  byName: string | null;
  at: Date;
}

/**
 * What staff see when they open a request. The address, landmark, access
 * instructions and mobile number are NOT here: see revealBookingContact.
 */
export interface StaffBookingDetailDTO {
  id: string;
  reference: string;
  status: BookingStatus;
  isGuest: boolean;
  contactName: string;
  bookingFor: "SELF" | "SOMEONE_ELSE";
  patientName: string | null;
  patientAgeBand: "UNDER_18" | "AGE_18_59" | "AGE_60_PLUS";
  requestedServiceName: string | null;
  service: {
    id: string;
    name: string;
    feeGuidanceMinPaise: number | null;
    feeGuidanceMaxPaise: number | null;
  } | null;
  concernLabel: string | null;
  concernText: string | null;
  existingCondition: string | null;
  accessibilityNeeds: string | null;
  locality: string;
  pinCode: string;
  pinCovered: boolean;
  preferredDate: string;
  preferredTimeSlot: TimeSlot;
  timeFlexible: boolean;
  possibleDuplicate: boolean;
  possibleUrgent: boolean;
  serviceNotOffered: boolean;
  practitionerShareConsentAt: Date | null;
  practitionerShareConsentSource: "FORM" | "CALL" | null;
  practitioner: { id: string; displayName: string } | null;
  arrivalWindowStart: Date | null;
  arrivalWindowEnd: Date | null;
  quotedFeePaise: number | null;
  customerAcceptedAt: Date | null;
  acceptanceValid: boolean;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: CancelReason | null;
  createdAt: Date;
  events: StaffEventDTO[];
  communications: StaffCommunicationDTO[];
  openChangeRequests: { id: string; type: "CANCEL" | "RESCHEDULE"; createdAt: Date }[];
  charges: {
    id: string;
    type: "CANCELLATION" | "RESCHEDULE";
    amountPaise: number;
    status: "PENDING" | "WAIVED" | "COLLECTED";
  }[];
  /** Part 8: what the practitioner recorded at the visit. */
  visit: {
    startedAt: Date | null;
    completedAt: Date | null;
    outcome: VisitOutcome | null;
    outcomeReason: string | null;
    deliveredServiceName: string | null;
    payment: {
      amountPaise: number;
      method: PaymentMethod | null;
      collectedAt: Date | null;
      note: string | null;
      noPaymentReason: string | null;
    } | null;
  };
  actions: AvailableAction[];
}

const detailInclude = {
  requestedService: {
    select: {
      id: true,
      name: true,
      slug: true,
      feeGuidanceMinPaise: true,
      feeGuidanceMaxPaise: true,
    },
  },
  finalService: {
    select: {
      id: true,
      name: true,
      slug: true,
      feeGuidanceMinPaise: true,
      feeGuidanceMaxPaise: true,
    },
  },
  concern: { select: { label: true } },
  assignedPractitioner: { select: { id: true, userId: true, displayName: true } },
  events: { orderBy: { createdAt: "asc" }, take: 200 },
  communications: { orderBy: { at: "asc" }, take: 200 },
  changeRequests: { where: { status: "OPEN" }, orderBy: { createdAt: "asc" } },
  charges: { orderBy: { createdAt: "asc" } },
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
} satisfies Prisma.BookingInclude;

type DetailRow = Prisma.BookingGetPayload<{ include: typeof detailInclude }>;

function serviceOf(b: Pick<DetailRow, "finalService" | "requestedService">) {
  return b.finalService ?? b.requestedService ?? null;
}

function guardFactsOf(
  b: {
    status: BookingStatus;
    finalServiceId: string | null;
    requestedServiceId: string | null;
    practitionerShareConsentAt: Date | null;
    assignedPractitionerId: string | null;
    quotedFeePaise: number | null;
    arrivalWindowStart: Date | null;
    arrivalWindowEnd: Date | null;
    customerAcceptedAt: Date | null;
    customerAcceptedPractitionerId: string | null;
  },
  pinCovered: boolean,
): GuardFacts {
  return {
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
  };
}

async function isPinCovered(client: Pick<Tx, "coverageArea">, pin: string): Promise<boolean> {
  const area = await client.coverageArea.findUnique({
    where: { pinCode: pin },
    select: { isActive: true },
  });
  return area?.isActive === true;
}

async function namesFor(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => x !== null))];
  if (unique.length === 0) return new Map();
  const users = await db.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

/**
 * REPRESENTATIVE or ADMIN. The request with its health text decrypted on the
 * server, its history and the actions valid now. Writes `booking.view_details`.
 */
export async function getBookingDetailForStaff(
  actor: Actor,
  bookingId: unknown,
  ctx: RequestContext,
): Promise<StaffBookingDetailDTO | null> {
  requireRole(actor, OPERATIONS_ROLES);
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  const b = await db.booking.findUnique({ where: { id: id.data }, include: detailInclude });
  if (!b) return null;
  authorizeOr404(
    actor,
    "booking.read.staff",
    staffResource({ userId: b.userId, assignedPractitionerUserId: b.assignedPractitioner?.userId }),
  );
  const pinCovered = await isPinCovered(db, b.pinCode);
  await writeAudit(db, actor, {
    action: "booking.view_details",
    targetType: "Booking",
    targetId: b.id,
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  const names = await namesFor([
    ...b.events.map((e) => e.actorUserId),
    ...b.communications.map((c) => c.byUserId),
  ]);
  const service = serviceOf(b);
  const acceptanceValid =
    b.customerAcceptedAt !== null &&
    b.assignedPractitionerId !== null &&
    b.customerAcceptedPractitionerId === b.assignedPractitionerId;
  return {
    id: b.id,
    reference: formatReferenceCode(b.referenceCode),
    status: b.status,
    isGuest: b.userId === null,
    contactName: b.contactName,
    bookingFor: b.bookingFor,
    patientName: b.patientName,
    patientAgeBand: b.patientAgeBand,
    requestedServiceName: b.requestedService?.name ?? null,
    service: service
      ? {
          id: service.id,
          name: service.name,
          feeGuidanceMinPaise: service.feeGuidanceMinPaise,
          feeGuidanceMaxPaise: service.feeGuidanceMaxPaise,
        }
      : null,
    concernLabel: b.concern?.label ?? null,
    concernText: fieldCipher.decryptOptional(b.concernTextEnc, BOOKING_ENC.concernText),
    existingCondition: fieldCipher.decryptOptional(
      b.existingConditionEnc,
      BOOKING_ENC.existingCondition,
    ),
    accessibilityNeeds: fieldCipher.decryptOptional(
      b.accessibilityNeedsEnc,
      BOOKING_ENC.accessibilityNeeds,
    ),
    locality: b.locality,
    pinCode: b.pinCode,
    pinCovered,
    preferredDate: dbDateToString(b.preferredDate),
    preferredTimeSlot: b.preferredTimeSlot,
    timeFlexible: b.timeFlexible,
    possibleDuplicate: b.possibleDuplicate,
    possibleUrgent: b.possibleUrgent,
    serviceNotOffered: b.serviceNotOffered,
    practitionerShareConsentAt: b.practitionerShareConsentAt,
    practitionerShareConsentSource: b.practitionerShareConsentSource,
    practitioner: b.assignedPractitioner
      ? { id: b.assignedPractitioner.id, displayName: b.assignedPractitioner.displayName }
      : null,
    arrivalWindowStart: b.arrivalWindowStart,
    arrivalWindowEnd: b.arrivalWindowEnd,
    quotedFeePaise: b.quotedFeePaise,
    customerAcceptedAt: b.customerAcceptedAt,
    acceptanceValid,
    confirmedAt: b.confirmedAt,
    cancelledAt: b.cancelledAt,
    cancelReason: b.cancelReason,
    createdAt: b.createdAt,
    events: b.events.map((e) => ({
      type: e.type,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      actorRole: e.actorRole,
      actorName: e.actorUserId ? (names.get(e.actorUserId) ?? null) : null,
      note: decryptNote(e.noteEnc, EVENT_NOTE_CONTEXT),
      at: e.createdAt,
    })),
    communications: b.communications.map((c) => ({
      channel: c.channel,
      direction: c.direction,
      note: decryptNote(c.noteEnc, COMM_NOTE_CONTEXT),
      byName: names.get(c.byUserId) ?? null,
      at: c.at,
    })),
    openChangeRequests: b.changeRequests.map((c) => ({
      id: c.id,
      type: c.type,
      createdAt: c.createdAt,
    })),
    charges: b.charges.map((c) => ({
      id: c.id,
      type: c.type,
      amountPaise: c.amountPaise,
      status: c.status,
    })),
    visit: {
      startedAt: b.visitStartedAt,
      completedAt: b.completedAt,
      outcome: b.visitOutcome,
      outcomeReason: decryptNote(b.visitOutcomeNoteEnc, OUTCOME_NOTE_CONTEXT),
      deliveredServiceName: b.deliveredService?.name ?? null,
      payment: b.payment ? { ...b.payment } : null,
    },
    actions: availableActions(guardFactsOf(b, pinCovered)),
  };
}

export type ContactField = "address" | "mobile";

export type RevealedContactDTO =
  | {
      field: "address";
      addressLine: string;
      landmark: string | null;
      accessInstructions: string | null;
      locality: string;
      pinCode: string;
    }
  | { field: "mobile"; mobileE164: string };

/**
 * REPRESENTATIVE or ADMIN. Reveals the address or the mobile number of one
 * request. Each call writes its own audit entry, even for the same person
 * and request a moment later.
 */
export async function revealBookingContact(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
): Promise<RevealedContactDTO> {
  requireRole(actor, OPERATIONS_ROLES);
  const { bookingId, field } = parseInput(
    z.strictObject({ bookingId: z.uuid(), field: z.enum(["address", "mobile"]) }),
    input,
  );
  const b = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      userId: true,
      contactMobileE164: true,
      addressLineEnc: true,
      landmarkEnc: true,
      accessInstructionsEnc: true,
      locality: true,
      pinCode: true,
      assignedPractitioner: { select: { userId: true } },
    },
  });
  if (!b) throw new NotFoundError();
  const resource = staffResource({
    userId: b.userId,
    assignedPractitionerUserId: b.assignedPractitioner?.userId,
  });
  authorizeOr404(actor, "booking.read.staff", resource);
  authorizeOr404(actor, "customerContact.read", resource);
  await writeAudit(db, actor, {
    action: field === "address" ? "booking.view_address" : "booking.view_mobile",
    targetType: "Booking",
    targetId: b.id,
    metadata: { audience: actor.role },
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
  if (field === "mobile") {
    if (!b.contactMobileE164) throw new WorkflowError(DETAILS_REMOVED);
    return { field, mobileE164: b.contactMobileE164 };
  }
  if (!b.addressLineEnc) throw new WorkflowError(DETAILS_REMOVED);
  return {
    field,
    addressLine: fieldCipher.decrypt(b.addressLineEnc, BOOKING_ENC.addressLine),
    landmark: fieldCipher.decryptOptional(b.landmarkEnc, BOOKING_ENC.landmark),
    accessInstructions: fieldCipher.decryptOptional(
      b.accessInstructionsEnc,
      BOOKING_ENC.accessInstructions,
    ),
    locality: b.locality,
    pinCode: b.pinCode,
  };
}

/** REPRESENTATIVE or ADMIN. Services staff may set on a request: those listed publicly now. */
export async function listAssignableServices(actor: Actor, now: Date = new Date()) {
  requireRole(actor, OPERATIONS_ROLES);
  authorize(actor, "booking.read.staff", ANY_BOOKING);
  const rows = await db.service.findMany({
    where: publicServiceWhere(now),
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, slug: true },
  });
  return rows
    .filter((s) => !isExcludedServiceText(s.name) && !isExcludedServiceText(s.slug))
    .map((s) => ({ id: s.id, name: s.name }));
}

// ------------------------------------------------------------------ workflow

const base = { note: optionalNote };
const windowFields = {
  practitionerId: z.uuid({ error: "Choose a practitioner." }),
  windowDate: z
    .string()
    .max(10)
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, { error: "Use a valid date." }),
  windowStart: z
    .string()
    .max(5)
    .regex(/^(\d{2}:\d{2})?$/, { error: "Use a time like 09:30." }),
  windowEnd: z
    .string()
    .max(5)
    .regex(/^(\d{2}:\d{2})?$/, { error: "Use a time like 09:30." }),
  /** "yes" when staff agreed the visit with the practitioner by phone despite their availability. */
  availabilityOverride: z.enum(["yes"]).optional(),
};
const newTimeFields = {
  newDate: z
    .string()
    .max(10)
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, { error: "Use a valid date." }),
  newTimeSlot: z.enum(TIME_SLOTS, { error: "Choose a time of day." }),
};

export const workflowInputSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("CLAIM"), ...base }),
  z.strictObject({
    action: z.literal("LOG_COMMUNICATION"),
    channel: z.enum(["CALL", "WHATSAPP", "SMS", "OTHER"], {
      error: "Choose how you contacted them.",
    }),
    direction: z.enum(["INBOUND", "OUTBOUND"]).default("OUTBOUND"),
    note: note().pipe(z.string().min(1, { error: "Write a short note." })),
  }),
  z.strictObject({
    action: z.literal("SET_SERVICE"),
    serviceId: z.uuid({ error: "Choose a service." }),
    ...base,
  }),
  z.strictObject({
    action: z.literal("RECORD_CONSENT"),
    confirmed: z.enum(["yes"], { error: "Tick to confirm the customer agreed." }),
    ...base,
  }),
  z.strictObject({
    action: z.literal("SET_FEE"),
    feeRupees: z
      .string()
      .max(12)
      .regex(/^[\d,. ]*$/, { error: "Enter the amount in rupees, like 1200." }),
    ...base,
  }),
  z.strictObject({ action: z.literal("MARK_AVAILABILITY_CHECKED"), ...base }),
  z.strictObject({ action: z.literal("ASSIGN"), ...windowFields, ...base }),
  z.strictObject({ action: z.literal("REASSIGN"), ...windowFields, ...base }),
  z.strictObject({
    action: z.literal("RECORD_ACCEPTANCE"),
    confirmed: z.enum(["yes"], { error: "Tick to confirm the customer accepted." }),
    ...base,
  }),
  z.strictObject({ action: z.literal("CONFIRM"), ...base }),
  z.strictObject({
    action: z.literal("MARK_RESCHEDULED"),
    newDate: z
      .string()
      .max(10)
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, { error: "Use a valid date." })
      .optional(),
    newTimeSlot: z.enum(TIME_SLOTS).optional(),
    ...base,
  }),
  z.strictObject({ action: z.literal("PROPOSE_NEW_TIME"), ...newTimeFields, ...base }),
  z.strictObject({
    action: z.literal("CANCEL"),
    reason: z.enum(CANCEL_REASONS, { error: "Choose a reason." }),
    ...base,
  }),
]);

export type WorkflowInput = z.output<typeof workflowInputSchema>;

/** Which policy action each workflow step needs. */
const POLICY_FOR: Record<WorkflowAction, Action> = {
  CLAIM: "booking.statusChange",
  LOG_COMMUNICATION: "communication.log",
  SET_SERVICE: "booking.setService",
  RECORD_CONSENT: "booking.recordConsent",
  SET_FEE: "booking.setFee",
  MARK_AVAILABILITY_CHECKED: "booking.statusChange",
  ASSIGN: "booking.assign",
  REASSIGN: "booking.assign",
  RECORD_ACCEPTANCE: "booking.recordConsent",
  CONFIRM: "booking.statusChange",
  START_VISIT: "visit.start",
  COMPLETE_VISIT: "visit.complete",
  MARK_RESCHEDULED: "booking.statusChange",
  PROPOSE_NEW_TIME: "booking.statusChange",
  CANCEL: "booking.statusChange",
};

const lockedSelect = {
  id: true,
  userId: true,
  status: true,
  pinCode: true,
  requestedServiceId: true,
  finalServiceId: true,
  practitionerShareConsentAt: true,
  assignedPractitionerId: true,
  assignedPractitioner: { select: { userId: true } },
  quotedFeePaise: true,
  arrivalWindowStart: true,
  arrivalWindowEnd: true,
  customerAcceptedAt: true,
  customerAcceptedPractitionerId: true,
} as const;

export type LockedBooking = Prisma.BookingGetPayload<{ select: typeof lockedSelect }>;

/** Internal: lock the booking row for the rest of the transaction and read it. */
export async function lockBooking(tx: Tx, bookingId: string): Promise<LockedBooking> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM "Booking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
  if (locked.length !== 1) throw new NotFoundError();
  return tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: lockedSelect });
}

/** Internal: one request at a time per practitioner, so two visits cannot overlap under races. */
async function lockPractitioner(tx: Tx, practitionerId: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"practitioner:" + practitionerId}))::text AS locked`;
}

export interface EventInput {
  type: BookingEventType;
  from?: BookingStatus | null;
  to?: BookingStatus | null;
  metadata?: Record<string, string | number | boolean | null>;
  note?: string;
}

/** Internal: append a BookingEvent (append-only table). */
export async function addEvent(
  tx: Tx,
  actor: UserActor,
  bookingId: string,
  e: EventInput,
  now: Date,
) {
  await tx.bookingEvent.create({
    data: {
      bookingId,
      type: e.type,
      fromStatus: e.from ?? null,
      toStatus: e.to ?? null,
      actorUserId: actor.userId,
      actorRole: actor.role,
      metadata: (e.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      noteEnc: encryptNote(e.note ?? "", EVENT_NOTE_CONTEXT),
      createdAt: now,
    },
  });
}

/**
 * Internal: move the booking along ONE edge of the transition table. Throws
 * unless the edge exists and the row is still in `from` (the row is locked,
 * so this is a second safety net).
 */
export async function moveStatus(
  tx: Tx,
  actor: UserActor,
  b: { id: string; status: BookingStatus },
  action: StatusAction,
  data: Prisma.BookingUncheckedUpdateManyInput,
  now: Date,
  extra: { note?: string; metadata?: Record<string, string | number | boolean | null> } = {},
): Promise<BookingStatus> {
  const t = findTransition(action, b.status);
  if (!t) throw new WorkflowError(GUARD_MESSAGES.WRONG_STATUS);
  const res = await tx.booking.updateMany({
    where: { id: b.id, status: b.status },
    data: { ...data, status: t.to },
  });
  if (res.count !== 1) throw new WorkflowError(GUARD_MESSAGES.WRONG_STATUS);
  if (t.from !== t.to) {
    await addEvent(
      tx,
      actor,
      b.id,
      {
        type: "STATUS_CHANGED",
        from: t.from,
        to: t.to,
        metadata: { action, ...extra.metadata },
        note: extra.note,
      },
      now,
    );
  }
  return t.to;
}

function throwGuards(action: WorkflowAction, facts: GuardFacts) {
  const failures = guardFailures(action, facts);
  if (failures.length > 0) {
    throw new WorkflowError(
      "This step cannot be done yet.",
      failures.map((c) => GUARD_MESSAGES[c]),
    );
  }
}

export interface WorkflowResult {
  message: string;
  /** Set when the quoted fee is outside the service's guidance (allowed, audit-logged). */
  feeCheck?: FeeCheck;
}

const CLEAR_ACCEPTANCE = {
  customerAcceptedAt: null,
  customerAcceptedPractitionerId: null,
} as const;

/**
 * REPRESENTATIVE or ADMIN. Runs one workflow step. Never trusts a status,
 * price, id or consent flag from the client: it reads them from the locked
 * row and checks the transition table, the guards and (for assignment)
 * eligibility again inside the transaction.
 */
export async function performWorkflowAction(
  actor: Actor,
  bookingIdInput: unknown,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<WorkflowResult> {
  requireRole(actor, OPERATIONS_ROLES);
  const bookingId = parseInput(z.uuid(), bookingIdInput);
  const data = parseInput(workflowInputSchema, input);

  return db.$transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    const resource = staffResource({
      userId: b.userId,
      assignedPractitionerUserId: b.assignedPractitioner?.userId,
    });
    authorizeOr404(actor, "booking.read.staff", resource);
    authorize(actor, POLICY_FOR[data.action], resource);
    const facts = guardFactsOf(b, await isPinCovered(tx, b.pinCode));

    switch (data.action) {
      case "CLAIM": {
        throwGuards("CLAIM", facts);
        await moveStatus(tx, actor, b, "CLAIM", {}, now, { note: data.note });
        return { message: "Request claimed. Call the customer next." };
      }

      case "LOG_COMMUNICATION": {
        throwGuards("LOG_COMMUNICATION", facts);
        await tx.communicationLog.create({
          data: {
            bookingId,
            channel: data.channel,
            direction: data.direction,
            noteEnc: encryptNote(data.note, COMM_NOTE_CONTEXT),
            byUserId: actor.userId,
            at: now,
          },
        });
        await addEvent(
          tx,
          actor,
          bookingId,
          { type: "COMMUNICATION_LOGGED", metadata: { channel: data.channel } },
          now,
        );
        return { message: "Communication logged." };
      }

      case "SET_SERVICE": {
        throwGuards("SET_SERVICE", facts);
        const service = await tx.service.findFirst({
          where: { id: data.serviceId, ...publicServiceWhere(now) },
          select: { id: true, name: true, slug: true },
        });
        if (
          !service ||
          isExcludedServiceText(service.name) ||
          isExcludedServiceText(service.slug)
        ) {
          throw fieldError("serviceId", "This service is not offered right now.");
        }
        await tx.booking.update({
          where: { id: bookingId },
          data: { finalServiceId: service.id, ...CLEAR_ACCEPTANCE },
        });
        await addEvent(
          tx,
          actor,
          bookingId,
          { type: "SERVICE_SET", metadata: { serviceId: service.id }, note: data.note },
          now,
        );
        return { message: `Service set to ${service.name}.` };
      }

      case "RECORD_CONSENT": {
        throwGuards("RECORD_CONSENT", facts);
        await tx.booking.update({
          where: { id: bookingId },
          data: { practitionerShareConsentAt: now, practitionerShareConsentSource: "CALL" },
        });
        await tx.consentRecord.create({
          data: {
            bookingId,
            type: "PRACTITIONER_SHARE",
            policyVersion: PRIVACY_NOTICE_VERSION,
            source: "CALL",
            recordedByUserId: actor.userId,
            acceptedAt: now,
          },
        });
        await addEvent(
          tx,
          actor,
          bookingId,
          {
            type: "CONSENT_RECORDED",
            metadata: { consent: "PRACTITIONER_SHARE", source: "CALL" },
            note: data.note,
          },
          now,
        );
        return { message: "Consent recorded." };
      }

      case "SET_FEE": {
        throwGuards("SET_FEE", facts);
        const feePaise = rupeesToPaise(data.feeRupees);
        if (feePaise === null)
          throw fieldError("feeRupees", "Enter the fee in rupees, for example 1200.");
        if (feePaise > 10_000_000) throw fieldError("feeRupees", "This fee is too large.");
        const service = facts.serviceId
          ? await tx.service.findUnique({
              where: { id: facts.serviceId },
              select: { feeGuidanceMinPaise: true, feeGuidanceMaxPaise: true },
            })
          : null;
        const feeCheck = checkFeeAgainstGuidance(
          feePaise,
          service?.feeGuidanceMinPaise ?? null,
          service?.feeGuidanceMaxPaise ?? null,
        );
        const changed = b.quotedFeePaise !== feePaise;
        await tx.booking.update({
          where: { id: bookingId },
          data: { quotedFeePaise: feePaise, ...(changed ? CLEAR_ACCEPTANCE : {}) },
        });
        await addEvent(
          tx,
          actor,
          bookingId,
          { type: "FEE_QUOTED", metadata: { feePaise, feeCheck }, note: data.note },
          now,
        );
        if (feeCheck === "BELOW_GUIDANCE" || feeCheck === "ABOVE_GUIDANCE") {
          await writeAudit(tx, actor, {
            action: "booking.fee_outside_guidance",
            targetType: "Booking",
            targetId: bookingId,
            metadata: {
              feePaise,
              guidanceMinPaise: service?.feeGuidanceMinPaise ?? null,
              guidanceMaxPaise: service?.feeGuidanceMaxPaise ?? null,
            },
            requestId: ctx.requestId,
            ipHash: ctx.ipHash,
          });
          return {
            message:
              "Fee saved. It is outside the service's fee guidance, so this was recorded in the audit log.",
            feeCheck,
          };
        }
        return { message: "Fee saved.", feeCheck };
      }

      case "MARK_AVAILABILITY_CHECKED": {
        throwGuards("MARK_AVAILABILITY_CHECKED", facts);
        await moveStatus(tx, actor, b, "MARK_AVAILABILITY_CHECKED", {}, now, { note: data.note });
        return { message: "Marked as availability checked." };
      }

      case "ASSIGN":
      case "REASSIGN": {
        throwGuards(data.action, facts);
        const window = parseArrivalWindow(data.windowDate, data.windowStart, data.windowEnd, now);
        if (!window.ok) throw fieldError(window.field, window.message);
        await lockPractitioner(tx, data.practitionerId);
        // Never trust the list shown in the form: check every rule again now.
        const e = await eligibilityInTransaction(tx, bookingId, data.practitionerId, window, now);
        if (!e) throw fieldError("practitionerId", "Choose a practitioner.");
        if (!e.eligible) {
          throw new WorkflowError(
            "This practitioner cannot be assigned.",
            e.reasons.map((r) => r.message),
          );
        }
        if (e.availability !== "AVAILABLE" && data.availabilityOverride !== "yes") {
          throw fieldError(
            "availabilityOverride",
            e.availability === "NOT_SET"
              ? "This practitioner has not set their availability. Tick the box once you have agreed the time with them by phone."
              : "This practitioner is not available at this time. Tick the box once you have agreed the time with them by phone.",
          );
        }
        const previous = b.assignedPractitionerId;
        const sameAsBefore = previous === data.practitionerId;
        await moveStatus(
          tx,
          actor,
          b,
          data.action,
          {
            assignedPractitionerId: data.practitionerId,
            finalServiceId: facts.serviceId,
            arrivalWindowStart: window.start,
            arrivalWindowEnd: window.end,
            confirmedAt: null,
            ...CLEAR_ACCEPTANCE,
          },
          now,
        );
        if (previous && !sameAsBefore) {
          await addEvent(
            tx,
            actor,
            bookingId,
            { type: "PRACTITIONER_UNASSIGNED", metadata: { practitionerId: previous } },
            now,
          );
        }
        if (!sameAsBefore) {
          await addEvent(
            tx,
            actor,
            bookingId,
            {
              type: "PRACTITIONER_ASSIGNED",
              metadata: { practitionerId: data.practitionerId },
              note: data.note,
            },
            now,
          );
        }
        await addEvent(
          tx,
          actor,
          bookingId,
          {
            type: "WINDOW_SET",
            metadata: { start: window.start.toISOString(), end: window.end.toISOString() },
            note: sameAsBefore ? data.note : undefined,
          },
          now,
        );
        if (e.availability !== "AVAILABLE") {
          await writeAudit(tx, actor, {
            action: "booking.assign_availability_override",
            targetType: "Booking",
            targetId: bookingId,
            metadata: { practitionerId: data.practitionerId, availability: e.availability },
            requestId: ctx.requestId,
            ipHash: ctx.ipHash,
          });
        }
        return {
          message:
            "Practitioner assigned. Tell the customer the practitioner's name, credentials, fee and arrival window, then record their acceptance.",
        };
      }

      case "RECORD_ACCEPTANCE": {
        throwGuards("RECORD_ACCEPTANCE", facts);
        await tx.booking.update({
          where: { id: bookingId },
          data: {
            customerAcceptedAt: now,
            customerAcceptedPractitionerId: b.assignedPractitionerId,
          },
        });
        await addEvent(
          tx,
          actor,
          bookingId,
          {
            type: "CUSTOMER_ACCEPTED",
            metadata: {
              practitionerId: b.assignedPractitionerId,
              feePaise: b.quotedFeePaise,
              windowStart: b.arrivalWindowStart?.toISOString() ?? null,
            },
            note: data.note,
          },
          now,
        );
        return { message: "Acceptance recorded. You can now confirm the visit." };
      }

      case "CONFIRM": {
        throwGuards("CONFIRM", facts);
        const window = { start: b.arrivalWindowStart!, end: b.arrivalWindowEnd! };
        if (window.start.getTime() <= now.getTime()) {
          throw new WorkflowError(
            "The arrival window has already started. Change the window first.",
          );
        }
        await lockPractitioner(tx, b.assignedPractitionerId!);
        const e = await eligibilityInTransaction(
          tx,
          bookingId,
          b.assignedPractitionerId!,
          window,
          now,
        );
        if (!e?.eligible) {
          throw new WorkflowError(
            "The assigned practitioner can no longer be confirmed for this visit.",
            e?.reasons.map((r) => r.message) ?? [],
          );
        }
        await moveStatus(tx, actor, b, "CONFIRM", { confirmedAt: now }, now, { note: data.note });
        return { message: "Visit confirmed. Send the customer the confirmed visit details." };
      }

      case "MARK_RESCHEDULED": {
        throwGuards("MARK_RESCHEDULED", facts);
        const hasNewTime = data.newDate !== undefined && data.newDate !== "";
        if (hasNewTime && !isValidPreferredDate(data.newDate!, now)) {
          throw fieldError("newDate", "Choose a date from today up to 60 days ahead.");
        }
        if (hasNewTime && !data.newTimeSlot)
          throw fieldError("newTimeSlot", "Choose a time of day.");
        await rescheduleLocked(
          tx,
          actor,
          b,
          now,
          data.note,
          hasNewTime ? { date: data.newDate!, slot: data.newTimeSlot! } : null,
          facts.pinCovered,
        );
        return {
          message: hasNewTime
            ? "Rescheduled. Check availability for the new time and assign a practitioner again."
            : "Marked as rescheduled. Propose a new time once agreed with the customer.",
        };
      }

      case "PROPOSE_NEW_TIME": {
        throwGuards("PROPOSE_NEW_TIME", facts);
        if (!isValidPreferredDate(data.newDate, now)) {
          throw fieldError("newDate", "Choose a date from today up to 60 days ahead.");
        }
        await moveStatus(
          tx,
          actor,
          b,
          "PROPOSE_NEW_TIME",
          { preferredDate: dateOnlyToDb(data.newDate), preferredTimeSlot: data.newTimeSlot },
          now,
          { note: data.note },
        );
        return { message: "New time saved. Assign a practitioner next." };
      }

      case "CANCEL": {
        throwGuards("CANCEL", facts);
        // A staff cancellation never creates a charge (charges come only from a
        // customer's change request, see applyChangeRequest).
        await moveStatus(
          tx,
          actor,
          b,
          "CANCEL",
          {
            cancelledAt: now,
            cancelReason: data.reason,
            cancelledBy: "SOMATRIX",
          },
          now,
          { note: data.note, metadata: { reason: data.reason } },
        );
        return { message: "Request cancelled. Let the customer know." };
      }
    }
  });
}

/**
 * Internal: RESCHEDULED, clearing the practitioner, window and acceptance,
 * and optionally straight on to AVAILABILITY_CHECKED with a new preferred
 * date and time. Used by the staff action and by applying a customer's
 * rescheduling request. Never creates a charge itself.
 */
export async function rescheduleLocked(
  tx: Tx,
  actor: UserActor,
  b: LockedBooking,
  now: Date,
  noteText: string,
  newTime: { date: string; slot: TimeSlot } | null,
  pinCovered: boolean,
  metadata: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  if (!RESCHEDULABLE.includes(b.status)) throw new WorkflowError(GUARD_MESSAGES.WRONG_STATUS);
  await moveStatus(
    tx,
    actor,
    b,
    "MARK_RESCHEDULED",
    {
      assignedPractitionerId: null,
      arrivalWindowStart: null,
      arrivalWindowEnd: null,
      confirmedAt: null,
      ...CLEAR_ACCEPTANCE,
    },
    now,
    { note: noteText, metadata },
  );
  if (b.assignedPractitionerId) {
    await addEvent(
      tx,
      actor,
      b.id,
      { type: "PRACTITIONER_UNASSIGNED", metadata: { practitionerId: b.assignedPractitionerId } },
      now,
    );
  }
  if (newTime) {
    const after: GuardFacts = {
      ...guardFactsOf(
        {
          ...b,
          assignedPractitionerId: null,
          arrivalWindowStart: null,
          arrivalWindowEnd: null,
          customerAcceptedAt: null,
          customerAcceptedPractitionerId: null,
        },
        pinCovered,
      ),
      status: "RESCHEDULED",
    };
    throwGuards("PROPOSE_NEW_TIME", after);
    await moveStatus(
      tx,
      actor,
      { id: b.id, status: "RESCHEDULED" },
      "PROPOSE_NEW_TIME",
      { preferredDate: dateOnlyToDb(newTime.date), preferredTimeSlot: newTime.slot },
      now,
      { metadata },
    );
  }
}

/** Is a status final? Re-exported for the panel. */
export function isFinalStatus(s: BookingStatus): boolean {
  return isFinal(s);
}
