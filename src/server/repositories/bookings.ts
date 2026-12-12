/**
 * Booking repository. Every function takes an Actor and scopes by it:
 *  - guests read a booking's tracking view only with its reference AND the
 *    mobile number used for the request (then through a short-lived grant);
 *  - customers read only bookings linked to their own account;
 *  - practitioners read only bookings assigned to them, after
 *    practitioner-sharing consent, and see visit details only inside the
 *    visibility window (src/server/authz/visibility.ts);
 *  - representatives and admins read everything, and each read of contact
 *    details is written to the audit log.
 * Functions return DTOs, never raw rows.
 */
import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import type { ConsentType } from "@/generated/prisma/enums";
import { fieldCipher } from "@/lib/security/fieldCipher";
import {
  formatReferenceCode,
  generateReferenceCode,
  parseReferenceCode,
} from "@/lib/utils/referenceCode";
import { dateOnlyToDb, dbDateToString } from "@/lib/utils/time";
import { indianMobile } from "@/lib/validation/common";
import {
  type Actor,
  ForbiddenError,
  hasRole,
  OPERATIONS_ROLES,
  requireRole,
  type UserActor,
} from "@/server/authz/actor";
import { authorize, type BookingResource, can } from "@/server/authz/can";
import { type PractitionerAccess, practitionerAccess } from "@/server/authz/visibility";
import { db, type Tx } from "@/server/db";
import type {
  BookingCreatedDTO,
  CustomerBookingDTO,
  BookingSummaryDTO,
  PractitionerBookingSummaryDTO,
  PractitionerPublicDTO,
  StaffBookingDTO,
  TrackingBookingDTO,
} from "@/server/dto/booking";
import {
  canRequestChange,
  chargeForCustomerChange,
  type ChargeSettings,
} from "@/server/bookings/charges";
import { mentionsServiceNotOffered, mentionsUrgentKeyword } from "@/server/bookings/flags";
import type { BookingRequest, ChangeRequestInput } from "@/server/bookings/requestSchema";
import { mapsSearchUrl } from "@/server/bookings/visitFlow";
import { NotFoundError, ValidationError } from "@/server/errors";
import { CHARGE_RULES_VERSION, PRIVACY_NOTICE_VERSION } from "@/server/policies";
import { assertServiceAllowed } from "@/server/services/serviceGuard";

import { receiptAvailable } from "@/server/receipts/receiptRules";

import { writeAudit } from "./audit";
import { assertCovered } from "./coverage";
import { publicServiceWhere } from "./services";
import { loadSettings } from "./settings";

/** Encryption contexts (bound as AAD so ciphertext cannot be moved between fields). */
const ENC = {
  concernText: "Booking.concernText",
  existingCondition: "Booking.existingCondition",
  accessibilityNeeds: "Booking.accessibilityNeeds",
  addressLine: "Booking.addressLine",
  landmark: "Booking.landmark",
  accessInstructions: "Booking.accessInstructions",
} as const;

/** possibleDuplicate: same mobile and same service within this window. */
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A mobile number may have at most this many open requests. */
export const MAX_OPEN_REQUESTS_PER_MOBILE = 3;
const OPEN_STATUSES = [
  "REQUEST_RECEIVED",
  "AWAITING_CUSTOMER_CALL",
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "VISIT_IN_PROGRESS",
  "RESCHEDULED",
] as const;

export class TooManyOpenRequestsError extends Error {
  readonly code = "TOO_MANY_OPEN_REQUESTS";
  constructor() {
    super(
      `There are already ${MAX_OPEN_REQUESTS_PER_MOBILE} open requests for this mobile number. Our team will contact you about them. You can follow them on the Track page, or contact us if you need something else.`,
    );
    this.name = "TooManyOpenRequestsError";
  }
}

// ------------------------------------------------------------------ create

/** Facts the booking service has already worked out (settings, time). */
export interface BookingRecordContext {
  now: Date;
  urgentKeywords: readonly string[];
  /** Part 9: set only after the booking service verified the follow-up link. */
  followUpOfBookingId?: string | null;
  /** Part 9: the earlier visit's concern, used when the follow-up picks a service. */
  followUpConcernId?: string | null;
}

async function uniqueReferenceCode(tx: Tx): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferenceCode();
    const clash = await tx.booking.findUnique({
      where: { referenceCode: code },
      select: { id: true },
    });
    if (!clash) return code;
  }
  throw new Error("Could not allocate a booking reference");
}

/**
 * Internal: called only by src/server/services/bookingService.ts, which has
 * already checked the actor and validated the input with the strict schema.
 * Inside one transaction this re-checks coverage, that the service is listed
 * publicly (never trusting the list the client saw) and the wet cupping guard,
 * applies the open-request limit, sets the staff flags, encrypts the
 * sensitive fields and records the event and consents. The request is
 * REQUEST_RECEIVED; it is never "confirmed" here.
 */
export async function insertBookingRequest(
  actor: Actor,
  data: BookingRequest,
  ctx: BookingRecordContext,
): Promise<BookingCreatedDTO> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") throw new ForbiddenError();
  const { now } = ctx;
  const freeText = [
    data.concernText,
    data.existingCondition,
    data.accessibilityNeeds,
    data.accessInstructions,
    data.landmark,
  ];
  const possibleUrgent = mentionsUrgentKeyword(freeText, ctx.urgentKeywords);

  const created = await db.$transaction(async (tx) => {
    // One request at a time per mobile number, so the open-request limit holds
    // under concurrent submits. The key is a hash computed by PostgreSQL.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"booking:" + data.contactMobile}))::text AS locked`;

    await assertCovered(tx, data.pinCode);

    if (data.serviceId) {
      const service = await tx.service.findFirst({
        where: { id: data.serviceId, ...publicServiceWhere(now) },
        select: { name: true, slug: true },
      });
      if (!service) throw notOffered("need");
      assertServiceAllowed(service);
    }
    const concernId =
      data.concernId ??
      (ctx.followUpOfBookingId ? (ctx.followUpConcernId ?? undefined) : undefined);
    if (concernId) {
      const concern = await tx.concern.findFirst({
        where: { id: concernId, isActive: true },
        select: { id: true },
      });
      if (!concern) throw notOffered("need");
    }

    const openCount = await tx.booking.count({
      where: { contactMobileE164: data.contactMobile, status: { in: [...OPEN_STATUSES] } },
    });
    if (openCount >= MAX_OPEN_REQUESTS_PER_MOBILE) throw new TooManyOpenRequestsError();

    const possibleDuplicate =
      (await tx.booking.count({
        where: {
          contactMobileE164: data.contactMobile,
          requestedServiceId: data.serviceId ?? null,
          ...(data.serviceId ? {} : { concernId: data.concernId ?? null }),
          createdAt: { gte: new Date(now.getTime() - DUPLICATE_WINDOW_MS) },
        },
      })) > 0;

    const unlisted = await tx.service.findMany({
      where: { NOT: publicServiceWhere(now) },
      select: { name: true },
    });
    const serviceNotOffered = mentionsServiceNotOffered(
      freeText,
      unlisted.map((u) => u.name),
    );

    const referenceCode = await uniqueReferenceCode(tx);
    const booking = await tx.booking.create({
      data: {
        referenceCode,
        userId: actor.kind === "user" ? actor.userId : null,
        contactName: data.contactName,
        contactMobileE164: data.contactMobile,
        bookingFor: data.bookingFor,
        patientName: data.bookingFor === "SOMEONE_ELSE" ? data.patientName : null,
        patientAgeBand: data.patientAgeBand,
        requestedServiceId: data.serviceId ?? null,
        concernId: concernId ?? null,
        followUpOfBookingId: ctx.followUpOfBookingId ?? null,
        concernTextEnc: fieldCipher.encryptOptional(data.concernText, ENC.concernText),
        existingConditionEnc: fieldCipher.encryptOptional(
          data.existingCondition,
          ENC.existingCondition,
        ),
        accessibilityNeedsEnc: fieldCipher.encryptOptional(
          data.accessibilityNeeds,
          ENC.accessibilityNeeds,
        ),
        addressLineEnc: fieldCipher.encrypt(data.addressLine, ENC.addressLine),
        landmarkEnc: fieldCipher.encryptOptional(data.landmark, ENC.landmark),
        accessInstructionsEnc: fieldCipher.encryptOptional(
          data.accessInstructions,
          ENC.accessInstructions,
        ),
        locality: data.locality,
        pinCode: data.pinCode,
        preferredDate: dateOnlyToDb(data.preferredDate),
        preferredTimeSlot: data.preferredTimeSlot,
        timeFlexible: data.timeFlexible,
        possibleDuplicate,
        possibleUrgent,
        serviceNotOffered,
        contactConsentAt: now,
        emergencyAckAt: now,
        // The charge rules and the privacy notice link are shown on the form
        // right above the send button; sending records that they were shown.
        chargeRulesAckAt: now,
        privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
        practitionerShareConsentAt: data.practitionerShareConsent ? now : null,
        practitionerShareConsentSource: data.practitionerShareConsent ? "FORM" : null,
      },
      select: { id: true, referenceCode: true, status: true },
    });

    const consentTypes: [ConsentType, string][] = [
      ["CONTACT", PRIVACY_NOTICE_VERSION],
      ["PRIVACY_NOTICE", PRIVACY_NOTICE_VERSION],
      ["EMERGENCY_ACK", PRIVACY_NOTICE_VERSION],
      ["CHARGE_RULES", CHARGE_RULES_VERSION],
    ];
    if (data.practitionerShareConsent)
      consentTypes.push(["PRACTITIONER_SHARE", PRIVACY_NOTICE_VERSION]);
    if (data.patientAgeBand === "UNDER_18")
      consentTypes.push(["GUARDIAN_DECLARATION", PRIVACY_NOTICE_VERSION]);
    const consents: Prisma.ConsentRecordCreateManyInput[] = consentTypes.map(([type, version]) => ({
      type,
      policyVersion: version,
      bookingId: booking.id,
      source: "FORM",
      acceptedAt: now,
    }));
    await tx.consentRecord.createMany({ data: consents });

    await tx.bookingEvent.create({
      data: {
        bookingId: booking.id,
        type: "CREATED",
        toStatus: "REQUEST_RECEIVED",
        actorUserId: actor.kind === "user" ? actor.userId : null,
        actorRole: actor.kind === "user" ? actor.role : "GUEST",
        createdAt: now,
        metadata: {
          possibleDuplicate,
          possibleUrgent,
          serviceNotOffered,
          followUp: Boolean(ctx.followUpOfBookingId),
        },
      },
    });

    if (serviceNotOffered) {
      await tx.staffTask.create({
        data: { type: "SERVICE_NOT_OFFERED", bookingId: booking.id, raisedByUserId: null },
      });
    }
    return booking;
  });

  return {
    bookingId: created.id,
    reference: formatReferenceCode(created.referenceCode),
    status: created.status,
  };
}

function notOffered(field: string): ValidationError {
  return new ValidationError(
    new z.ZodError([
      {
        code: "custom",
        path: [field],
        message: "This option is not available. Please choose another or ask us to help.",
        input: undefined,
      },
    ]),
  );
}

// ------------------------------------------------------------------ shared mapping

const bookingInclude = {
  requestedService: { select: { name: true } },
  finalService: { select: { name: true } },
  concern: { select: { label: true } },
  assignedPractitioner: {
    select: {
      userId: true,
      displayName: true,
      displayConsentAt: true,
      status: true,
      credentials: {
        where: { showToCustomers: true, verifiedAt: { not: null } },
        select: { type: true, title: true, issuer: true },
        orderBy: { createdAt: "asc" },
      },
    },
  },
} satisfies Prisma.BookingInclude;

type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

/** The facts the authorization policy needs about a booking. */
function bookingResource(b: BookingRow, access?: PractitionerAccess): BookingResource {
  return {
    type: "booking",
    customerUserId: b.userId,
    assignedPractitionerUserId: b.assignedPractitioner?.userId ?? null,
    practitionerAccess: access,
  };
}

const PRACTITIONER_SHOWN_FROM: readonly string[] = [
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "VISIT_IN_PROGRESS",
  "COMPLETED",
];

function practitionerForCustomer(b: BookingRow): PractitionerPublicDTO | null {
  const p = b.assignedPractitioner;
  if (!p || !p.displayConsentAt || p.status !== "VERIFIED") return null;
  if (!PRACTITIONER_SHOWN_FROM.includes(b.status)) return null;
  return {
    displayName: p.displayName,
    credentials: p.credentials.map((c) => ({ type: c.type, title: c.title, issuer: c.issuer })),
  };
}

function serviceNameOf(b: BookingRow): string | null {
  return b.finalService?.name ?? b.requestedService?.name ?? null;
}

function toSummaryDTO(b: BookingRow): BookingSummaryDTO {
  return {
    id: b.id,
    reference: formatReferenceCode(b.referenceCode),
    status: b.status,
    serviceName: serviceNameOf(b),
    concernLabel: b.concern?.label ?? null,
    preferredDate: dbDateToString(b.preferredDate),
    preferredTimeSlot: b.preferredTimeSlot,
    locality: b.locality,
    arrivalWindowStart: b.arrivalWindowStart,
    arrivalWindowEnd: b.arrivalWindowEnd,
    quotedFeePaise: b.quotedFeePaise,
    practitioner: practitionerForCustomer(b),
    cancelReason: b.cancelReason,
    createdAt: b.createdAt,
  };
}

function toCustomerDTO(b: BookingRow): CustomerBookingDTO {
  return {
    ...toSummaryDTO(b),
    contactName: b.contactName,
    contactMobileE164: b.contactMobileE164,
    bookingFor: b.bookingFor,
    patientName: b.patientName,
    patientAgeBand: b.patientAgeBand,
    addressLine: b.addressLineEnc ? fieldCipher.decrypt(b.addressLineEnc, ENC.addressLine) : null,
    landmark: fieldCipher.decryptOptional(b.landmarkEnc, ENC.landmark),
    pinCode: b.pinCode,
    accessInstructions: fieldCipher.decryptOptional(
      b.accessInstructionsEnc,
      ENC.accessInstructions,
    ),
    concernText: fieldCipher.decryptOptional(b.concernTextEnc, ENC.concernText),
    existingCondition: fieldCipher.decryptOptional(b.existingConditionEnc, ENC.existingCondition),
    accessibilityNeeds: fieldCipher.decryptOptional(
      b.accessibilityNeedsEnc,
      ENC.accessibilityNeeds,
    ),
    timeFlexible: b.timeFlexible,
  };
}

function toStaffDTO(b: BookingRow): StaffBookingDTO {
  return {
    ...toCustomerDTO(b),
    userId: b.userId,
    isGuest: b.userId === null,
    requestedServiceName: b.requestedService?.name ?? null,
    finalServiceName: b.finalService?.name ?? null,
    possibleDuplicate: b.possibleDuplicate,
    possibleUrgent: b.possibleUrgent,
    serviceNotOffered: b.serviceNotOffered,
    practitionerShareConsentAt: b.practitionerShareConsentAt,
    practitionerShareConsentSource: b.practitionerShareConsentSource,
    assignedPractitionerId: b.assignedPractitionerId,
    customerAcceptedAt: b.customerAcceptedAt,
    customerAcceptedPractitionerId: b.customerAcceptedPractitionerId,
    confirmedAt: b.confirmedAt,
    completedAt: b.completedAt,
    cancelledAt: b.cancelledAt,
    followUpOfBookingId: b.followUpOfBookingId,
    updatedAt: b.updatedAt,
  };
}

// ------------------------------------------------------------------ tracking (guests and customers)

const trackingInclude = {
  ...bookingInclude,
  events: {
    where: { toStatus: { not: null } },
    select: { toStatus: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  },
  charges: {
    where: { status: "PENDING" },
    select: {
      type: true,
      amountPaise: true,
      createdAt: true,
      changeRequest: { select: { createdAt: true, statusAtRequest: true } },
    },
    orderBy: { createdAt: "asc" },
  },
  payment: { select: { amountPaise: true, method: true, collectedAt: true } },
  feedback: { select: { id: true } },
  changeRequests: {
    where: { status: "OPEN", initiatedBy: "CUSTOMER" },
    select: { type: true, requestedNewDate: true, requestedNewTimeSlot: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.BookingInclude;

type TrackingRow = Prisma.BookingGetPayload<{ include: typeof trackingInclude }>;

const VISIT_SHOWN_FROM: readonly string[] = ["CONFIRMED", "VISIT_IN_PROGRESS", "COMPLETED"];

/**
 * The tracking view. Built field by field from an allow-list: it never reads
 * the encrypted columns, contact details or flags.
 */
function toTrackingDTO(b: TrackingRow, settings: ChargeSettings): TrackingBookingDTO {
  return {
    id: b.id,
    reference: formatReferenceCode(b.referenceCode),
    status: b.status,
    serviceName: serviceNameOf(b),
    preferredDate: dbDateToString(b.preferredDate),
    preferredTimeSlot: b.preferredTimeSlot,
    timeFlexible: b.timeFlexible,
    createdAt: b.createdAt,
    timeline: b.events.flatMap((e) =>
      e.toStatus ? [{ status: e.toStatus, at: e.createdAt }] : [],
    ),
    practitioner: practitionerForCustomer(b),
    visit: VISIT_SHOWN_FROM.includes(b.status)
      ? {
          arrivalWindowStart: b.arrivalWindowStart,
          arrivalWindowEnd: b.arrivalWindowEnd,
          quotedFeePaise: b.quotedFeePaise,
        }
      : null,
    pendingCharges: b.charges.map((c) => ({
      type: c.type,
      amountPaise: c.amountPaise,
      createdAt: c.createdAt,
      requestedAt: c.changeRequest?.createdAt ?? null,
      statusAtRequest: c.changeRequest?.statusAtRequest ?? null,
    })),
    afterVisit:
      b.status === "COMPLETED"
        ? {
            receiptAvailable: receiptAvailable(b),
            feedbackGiven: b.feedback !== null,
            canFollowUp: true,
          }
        : null,
    openChangeRequests: b.changeRequests.map((c) => ({
      type: c.type,
      newDate: c.requestedNewDate ? dbDateToString(c.requestedNewDate) : null,
      newTimeSlot: c.requestedNewTimeSlot,
      createdAt: c.createdAt,
    })),
    canRequestChange: canRequestChange(b.status),
    chargeIfCancelPaise: chargeForCustomerChange("CANCEL", b.status, settings),
    chargeIfReschedulePaise: chargeForCustomerChange("RESCHEDULE", b.status, settings),
  };
}

/** Constant-time comparison of two mobile numbers (E.164). */
function sameMobile(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Used when the reference is malformed, so the lookup still does the same work. */
const NO_SUCH_REFERENCE = "0000000000";

/**
 * Guest tracking: the booking id when the reference AND the mobile number used
 * for the request both match, else null. Wrong code, wrong mobile and unknown
 * request all give the same null after the same work, so a guess learns
 * nothing.
 */
export async function findBookingIdByReferenceAndMobile(
  reference: unknown,
  mobile: unknown,
): Promise<string | null> {
  const code = typeof reference === "string" ? parseReferenceCode(reference.slice(0, 40)) : null;
  const e164 = indianMobile.safeParse(typeof mobile === "string" ? mobile : "");
  const row = await db.booking.findUnique({
    where: { referenceCode: code ?? NO_SUCH_REFERENCE },
    select: { id: true, contactMobileE164: true },
  });
  const presented = e164.success ? e164.data : "+910000000000";
  const matches = sameMobile(row?.contactMobileE164 ?? "+910000000001", presented);
  return row && code && e164.success && matches ? row.id : null;
}

/**
 * Internal: the tracking view for a booking id taken from a verified tracking
 * grant (src/lib/security/trackingGrant.ts). Callers must have checked the
 * grant; see src/server/services/bookingService.ts.
 */
export async function getTrackingForGrantHolder(
  bookingId: string,
): Promise<TrackingBookingDTO | null> {
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  const b = await db.booking.findUnique({ where: { id: id.data }, include: trackingInclude });
  if (!b) return null;
  return toTrackingDTO(b, await loadSettings());
}

/** Whether the customer's email address is verified (needed before showing their bookings). */
async function customerEmailVerified(actor: UserActor): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: actor.userId },
    select: { emailVerifiedAt: true },
  });
  return Boolean(user?.emailVerifiedAt);
}

export type CustomerTrackingList =
  { emailVerified: false } | { emailVerified: true; bookings: TrackingBookingDTO[] };

/** CUSTOMER only: their own bookings, newest first, once their email is verified. */
export async function listTrackingForCustomer(actor: Actor): Promise<CustomerTrackingList> {
  requireRole(actor, ["CUSTOMER"]);
  if (!(await customerEmailVerified(actor))) return { emailVerified: false };
  const rows = await db.booking.findMany({
    where: { userId: actor.userId },
    include: trackingInclude,
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const settings = await loadSettings();
  return {
    emailVerified: true,
    bookings: rows
      .filter((b) => can(actor, "booking.read.own", bookingResource(b)))
      .map((b) => toTrackingDTO(b, settings)),
  };
}

/** CUSTOMER only: one of their own bookings, or null (also for an unverified email). */
export async function getTrackingForCustomer(
  actor: Actor,
  bookingId: unknown,
): Promise<TrackingBookingDTO | null> {
  requireRole(actor, ["CUSTOMER"]);
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  if (!(await customerEmailVerified(actor))) return null;
  const b = await db.booking.findFirst({
    where: { id: id.data, userId: actor.userId },
    include: trackingInclude,
  });
  if (!b || !can(actor, "booking.read.own", bookingResource(b))) return null;
  return toTrackingDTO(b, await loadSettings());
}

// ------------------------------------------------------------------ change requests

export class ChangeNotAllowedError extends Error {
  readonly code = "CHANGE_NOT_ALLOWED";
  constructor(message: string) {
    super(message);
    this.name = "ChangeNotAllowedError";
  }
}

/**
 * Internal: called only by the booking service after it has checked who is
 * asking (a tracking grant for this booking, or the customer who owns it).
 * Records a ChangeRequest only. It never changes the booking's status: a
 * representative applies it (Part 7), and any charge is decided by the
 * status saved here.
 */
export async function insertCustomerChangeRequest(
  actor: Actor,
  bookingId: string,
  input: ChangeRequestInput,
  now: Date,
): Promise<{ chargePaise: number }> {
  const settings = await loadSettings();
  return db.$transaction(async (tx) => {
    // Lock the booking row so the status we record is the status at this moment.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM "Booking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
    if (locked.length !== 1) throw new NotFoundError();
    const b = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { status: true },
    });
    if (!canRequestChange(b.status)) {
      throw new ChangeNotAllowedError(
        "This request can no longer be changed online. Please contact us if you need help.",
      );
    }
    const open = await tx.changeRequest.count({
      where: { bookingId, type: input.type, status: "OPEN" },
    });
    if (open > 0) {
      throw new ChangeNotAllowedError(
        input.type === "CANCEL"
          ? "You have already asked to cancel. Our team will contact you."
          : "You have already asked to change the time. Our team will contact you.",
      );
    }
    const chargePaise = chargeForCustomerChange(input.type, b.status, settings);
    const cr = await tx.changeRequest.create({
      data: {
        bookingId,
        type: input.type,
        initiatedBy: "CUSTOMER",
        requestedNewDate: input.type === "RESCHEDULE" ? dateOnlyToDb(input.newDate) : null,
        requestedNewTimeSlot: input.type === "RESCHEDULE" ? input.newTimeSlot : null,
        statusAtRequest: b.status,
        createdAt: now,
      },
      select: { id: true },
    });
    await tx.bookingEvent.create({
      data: {
        bookingId,
        type: "CHANGE_REQUESTED",
        actorUserId: actor.kind === "user" ? actor.userId : null,
        actorRole: actor.kind === "user" ? actor.role : "GUEST",
        createdAt: now,
        metadata: { changeRequestId: cr.id, type: input.type, chargeMayApply: chargePaise > 0 },
      },
    });
    return { chargePaise };
  });
}

/** CUSTOMER only: whether this booking is theirs (for change requests from /account). */
export async function customerOwnsBooking(actor: Actor, bookingId: unknown): Promise<boolean> {
  requireRole(actor, ["CUSTOMER"]);
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return false;
  if (!(await customerEmailVerified(actor))) return false;
  const b = await db.booking.findFirst({
    where: { id: id.data, userId: actor.userId },
    include: bookingInclude,
  });
  return b !== null && can(actor, "booking.read.own", bookingResource(b));
}

// ------------------------------------------------------------------ customers

/** CUSTOMER only, own bookings only. Returns null for anyone else's booking. */
export async function getBookingForCustomer(
  actor: Actor,
  bookingId: unknown,
): Promise<CustomerBookingDTO | null> {
  requireRole(actor, ["CUSTOMER"]);
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  const b = await db.booking.findFirst({
    where: { id: id.data, userId: actor.userId },
    include: bookingInclude,
  });
  if (!b || !can(actor, "booking.read.own", bookingResource(b))) return null;
  return toCustomerDTO(b);
}

/** CUSTOMER only. Summaries of their own bookings (no address or health text). */
export async function listBookingsForCustomer(actor: Actor): Promise<BookingSummaryDTO[]> {
  requireRole(actor, ["CUSTOMER"]);
  const rows = await db.booking.findMany({
    where: { userId: actor.userId },
    include: bookingInclude,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.filter((b) => can(actor, "booking.read.own", bookingResource(b))).map(toSummaryDTO);
}

// ------------------------------------------------------------------ practitioners

export async function verifiedPractitionerIdFor(actor: Actor): Promise<string> {
  requireRole(actor, ["PRACTITIONER"]);
  const profile = await db.practitionerProfile.findFirst({
    where: { userId: actor.userId, status: "VERIFIED", user: { status: "ACTIVE" } },
    select: { id: true },
  });
  if (!profile) throw new ForbiddenError();
  return profile.id;
}

async function toPractitionerDTO(
  actor: Actor,
  b: BookingRow,
  settings: Awaited<ReturnType<typeof loadSettings>>,
  now: Date,
  withDetails: boolean,
): Promise<PractitionerBookingSummaryDTO | null> {
  const access = practitionerAccess(b, settings, now);
  if (access === "NONE" || !can(actor, "booking.read.assigned", bookingResource(b, access))) {
    return null;
  }
  // Erased or anonymised details are never shown, even inside the window.
  const detailsAvailable =
    can(actor, "customerContact.read", bookingResource(b, access)) &&
    b.addressLineEnc !== null &&
    b.contactMobileE164 !== null;
  const summary: PractitionerBookingSummaryDTO = {
    id: b.id,
    reference: formatReferenceCode(b.referenceCode),
    status: b.status,
    serviceName: serviceNameOf(b),
    preferredDate: dbDateToString(b.preferredDate),
    arrivalWindowStart: b.arrivalWindowStart,
    arrivalWindowEnd: b.arrivalWindowEnd,
    detailsAvailable,
    visitDetails: null,
  };
  if (!withDetails || !detailsAvailable) return summary;

  await writeAudit(db, actor, {
    action: "booking.view_contact",
    targetType: "Booking",
    targetId: b.id,
    metadata: { audience: "PRACTITIONER" },
  });
  if (!b.addressLineEnc || !b.contactMobileE164) return summary;
  const addressLine = fieldCipher.decrypt(b.addressLineEnc, ENC.addressLine);
  summary.visitDetails = {
    patientName: b.patientName ?? b.contactName,
    patientAgeBand: b.patientAgeBand,
    contactMobileE164: b.contactMobileE164,
    addressLine,
    landmark: fieldCipher.decryptOptional(b.landmarkEnc, ENC.landmark),
    locality: b.locality,
    pinCode: b.pinCode,
    accessInstructions: fieldCipher.decryptOptional(
      b.accessInstructionsEnc,
      ENC.accessInstructions,
    ),
    concernLabel: b.concern?.label ?? null,
    concernText: fieldCipher.decryptOptional(b.concernTextEnc, ENC.concernText),
    existingCondition: fieldCipher.decryptOptional(b.existingConditionEnc, ENC.existingCondition),
    accessibilityNeeds: fieldCipher.decryptOptional(
      b.accessibilityNeedsEnc,
      ENC.accessibilityNeeds,
    ),
    mapsUrl: mapsSearchUrl({ addressLine, locality: b.locality, pinCode: b.pinCode }),
  };
  return summary;
}

/**
 * PRACTITIONER only. Null unless the booking is assigned to this practitioner
 * and practitioner-sharing consent is recorded. Visit details only inside the
 * visibility window.
 */
export async function getBookingForPractitioner(
  actor: Actor,
  bookingId: unknown,
  now: Date = new Date(),
): Promise<PractitionerBookingSummaryDTO | null> {
  const practitionerId = await verifiedPractitionerIdFor(actor);
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  const b = await db.booking.findFirst({
    where: {
      id: id.data,
      assignedPractitionerId: practitionerId,
      practitionerShareConsentAt: { not: null },
    },
    include: bookingInclude,
  });
  if (!b) return null;
  return toPractitionerDTO(actor, b, await loadSettings(), now, true);
}

/**
 * PRACTITIONER only. Their assigned bookings, newest arrival window first.
 * Summaries only (service, date, window, status): customer details are
 * opened one visit at a time, and each opening is audit-logged.
 */
export async function listBookingsForPractitioner(
  actor: Actor,
  now: Date = new Date(),
): Promise<PractitionerBookingSummaryDTO[]> {
  const practitionerId = await verifiedPractitionerIdFor(actor);
  const rows = await db.booking.findMany({
    where: { assignedPractitionerId: practitionerId, practitionerShareConsentAt: { not: null } },
    include: bookingInclude,
    orderBy: [{ arrivalWindowStart: "desc" }, { createdAt: "desc" }],
    take: 100,
  });
  const settings = await loadSettings();
  const out: PractitionerBookingSummaryDTO[] = [];
  for (const b of rows) {
    const dto = await toPractitionerDTO(actor, b, settings, now, false);
    if (dto) out.push(dto);
  }
  return out;
}

// ------------------------------------------------------------------ operations

/** REPRESENTATIVE or ADMIN. Each call is audit-logged (staff view of address and mobile). */
export async function getBookingForStaff(
  actor: Actor,
  bookingId: unknown,
  context: { requestId?: string; ipHash?: string } = {},
): Promise<StaffBookingDTO | null> {
  requireRole(actor, OPERATIONS_ROLES);
  const id = z.uuid().safeParse(bookingId);
  if (!id.success) return null;
  const b = await db.booking.findUnique({ where: { id: id.data }, include: bookingInclude });
  if (!b) return null;
  authorize(actor, "booking.read.staff", bookingResource(b));
  authorize(actor, "customerContact.read", bookingResource(b));
  await writeAudit(db, actor, {
    action: "booking.view_contact",
    targetType: "Booking",
    targetId: b.id,
    metadata: { audience: actor.role },
    requestId: context.requestId ?? null,
    ipHash: context.ipHash ?? null,
  });
  return toStaffDTO(b);
}

/** True when the actor is operations staff. Re-exported for callers that branch on it. */
export function isOperations(actor: Actor): boolean {
  return hasRole(actor, OPERATIONS_ROLES);
}

/** Encryption contexts for booking fields, shared with the operations repository. */
export { ENC as BOOKING_ENC };
