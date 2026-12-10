/**
 * Booking repository. Every function takes an Actor and scopes by it:
 *  - guests read a booking only with its reference AND tracking token;
 *  - customers read only bookings linked to their own account;
 *  - practitioners read only bookings assigned to them, after
 *    practitioner-sharing consent, and see visit details only inside the
 *    visibility window (src/server/authz/visibility.ts);
 *  - representatives and admins read everything, and each read of contact
 *    details is written to the audit log.
 * Functions return DTOs, never raw rows.
 */
import "server-only";

import { z } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import type { ConsentType } from "@/generated/prisma/enums";
import { fieldCipher } from "@/lib/security/fieldCipher";
import { generateToken, hashToken, tokenMatchesHash } from "@/lib/security/tokens";
import {
  formatReferenceCode,
  generateReferenceCode,
  parseReferenceCode,
} from "@/lib/utils/referenceCode";
import { daysBetween, dateOnlyToDb, dbDateToString, istDateString } from "@/lib/utils/time";
import { indianMobile, optionalText, pinCode, requiredText } from "@/lib/validation/common";
import {
  type Actor,
  ForbiddenError,
  hasRole,
  OPERATIONS_ROLES,
  requireRole,
} from "@/server/authz/actor";
import { authorize, type BookingResource, can } from "@/server/authz/can";
import { type PractitionerAccess, practitionerAccess } from "@/server/authz/visibility";
import { db, type Tx } from "@/server/db";
import type {
  BookingCreatedDTO,
  CustomerBookingDTO,
  GuestBookingDTO,
  PractitionerBookingSummaryDTO,
  PractitionerPublicDTO,
  StaffBookingDTO,
} from "@/server/dto/booking";
import { parseInput, ValidationError } from "@/server/errors";
import { CHARGE_RULES_VERSION, PRIVACY_NOTICE_VERSION } from "@/server/policies";
import { assertServiceAllowed, mentionsExcludedService } from "@/server/services/serviceGuard";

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

const MAX_DAYS_AHEAD = 60;
const DUPLICATE_LOOKBACK_DAYS = 7;
const OPEN_STATUSES = [
  "REQUEST_RECEIVED",
  "AWAITING_CUSTOMER_CALL",
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "RESCHEDULED",
] as const;

// ------------------------------------------------------------------ create

export const createBookingSchema = z
  .strictObject({
    contactName: requiredText(80, "Your name"),
    contactMobile: indianMobile,
    bookingFor: z.enum(["SELF", "SOMEONE_ELSE"]),
    patientName: optionalText(80),
    patientAgeBand: z.enum(["UNDER_18", "AGE_18_59", "AGE_60_PLUS"]),
    /** Omit both serviceId and concernId for "Not sure, help me choose". */
    serviceId: z.uuid().optional(),
    concernId: z.uuid().optional(),
    addressLine: requiredText(300, "Address"),
    landmark: optionalText(120),
    locality: requiredText(80, "Locality"),
    pinCode,
    accessInstructions: optionalText(300),
    concernText: optionalText(500),
    existingCondition: optionalText(300),
    accessibilityNeeds: optionalText(300),
    preferredDate: z.iso.date(),
    preferredTimeSlot: z.enum(["MORNING", "AFTERNOON", "EVENING"]),
    timeFlexible: z.boolean().default(false),
    contactConsent: z.literal(true, { error: "Please agree so our team can contact you." }),
    privacyNoticeAccepted: z.literal(true, { error: "Please read and accept the privacy notice." }),
    emergencyAcknowledged: z.literal(true, {
      error: "Please confirm you understand SOMATRIX is not an emergency service.",
    }),
    chargeRulesAcknowledged: z.literal(true, {
      error: "Please confirm you have read the cancellation and rescheduling charges.",
    }),
    practitionerShareConsent: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.bookingFor === "SOMEONE_ELSE" && !v.patientName) {
      ctx.addIssue({
        code: "custom",
        path: ["patientName"],
        message: "Please enter the name of the person the visit is for.",
      });
    }
  });

export type CreateBookingInput = z.input<typeof createBookingSchema>;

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
 * Guests and customers. Records the request as REQUEST_RECEIVED; it is never
 * "confirmed" here. Rejects pin codes outside active coverage and services
 * that are not publicly offered (wet cupping can never be one).
 */
export async function createBookingRequest(
  actor: Actor,
  input: unknown,
  now: Date = new Date(),
): Promise<BookingCreatedDTO> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") throw new ForbiddenError();
  const data = parseInput(createBookingSchema, input);

  const today = istDateString(now);
  const ahead = daysBetween(today, data.preferredDate);
  if (ahead < 0 || ahead > MAX_DAYS_AHEAD) {
    throw new ValidationError(
      new z.ZodError([
        {
          code: "custom",
          path: ["preferredDate"],
          message: `Please choose a date from today up to ${MAX_DAYS_AHEAD} days ahead.`,
          input: undefined,
        },
      ]),
    );
  }

  const serviceNotOffered = mentionsExcludedService(
    data.concernText,
    data.existingCondition,
    data.accessibilityNeeds,
    data.accessInstructions,
  );
  const guestAccessToken = actor.kind === "guest" ? generateToken() : null;

  const created = await db.$transaction(async (tx) => {
    await assertCovered(tx, data.pinCode);

    // Re-check the service now, with the same rule as the public list
    // (getPublicServices). Never trust the list the client saw.
    if (data.serviceId) {
      const service = await tx.service.findFirst({
        where: { id: data.serviceId, ...publicServiceWhere(now) },
        select: { name: true, slug: true },
      });
      if (!service) throw notOffered("serviceId");
      assertServiceAllowed(service);
    }
    if (data.concernId) {
      const concern = await tx.concern.findFirst({
        where: { id: data.concernId, isActive: true },
        select: { id: true },
      });
      if (!concern) throw notOffered("concernId");
    }

    const lookback = new Date(now.getTime() - DUPLICATE_LOOKBACK_DAYS * 86_400_000);
    const possibleDuplicate =
      (await tx.booking.count({
        where: {
          contactMobileE164: data.contactMobile,
          createdAt: { gte: lookback },
          status: { in: [...OPEN_STATUSES] },
        },
      })) > 0;

    const referenceCode = await uniqueReferenceCode(tx);
    const booking = await tx.booking.create({
      data: {
        referenceCode,
        guestAccessTokenHash: guestAccessToken ? hashToken(guestAccessToken) : null,
        userId: actor.kind === "user" ? actor.userId : null,
        contactName: data.contactName,
        contactMobileE164: data.contactMobile,
        bookingFor: data.bookingFor,
        patientName: data.bookingFor === "SOMEONE_ELSE" ? data.patientName : null,
        patientAgeBand: data.patientAgeBand,
        requestedServiceId: data.serviceId ?? null,
        concernId: data.concernId ?? null,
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
        serviceNotOffered,
        contactConsentAt: now,
        emergencyAckAt: now,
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
        metadata: { possibleDuplicate, serviceNotOffered },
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
    guestAccessToken,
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

function toGuestDTO(b: BookingRow): GuestBookingDTO {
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
    ...toGuestDTO(b),
    contactName: b.contactName,
    contactMobileE164: b.contactMobileE164,
    bookingFor: b.bookingFor,
    patientName: b.patientName,
    patientAgeBand: b.patientAgeBand,
    addressLine: fieldCipher.decrypt(b.addressLineEnc, ENC.addressLine),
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

// ------------------------------------------------------------------ guests

/**
 * Anyone holding the reference and the tracking token. Returns null (never
 * "forbidden") when either is wrong, so a reference alone reveals nothing.
 */
export async function getBookingForGuest(
  _actor: Actor,
  reference: unknown,
  token: unknown,
): Promise<GuestBookingDTO | null> {
  if (typeof reference !== "string" || typeof token !== "string" || token.length > 200) return null;
  const code = parseReferenceCode(reference);
  if (!code) return null;
  const b = await db.booking.findUnique({
    where: { referenceCode: code },
    include: bookingInclude,
  });
  if (!b?.guestAccessTokenHash || !tokenMatchesHash(token, b.guestAccessTokenHash)) return null;
  return toGuestDTO(b);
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
export async function listBookingsForCustomer(actor: Actor): Promise<GuestBookingDTO[]> {
  requireRole(actor, ["CUSTOMER"]);
  const rows = await db.booking.findMany({
    where: { userId: actor.userId },
    include: bookingInclude,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.filter((b) => can(actor, "booking.read.own", bookingResource(b))).map(toGuestDTO);
}

// ------------------------------------------------------------------ practitioners

async function verifiedPractitionerIdFor(actor: Actor): Promise<string> {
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
): Promise<PractitionerBookingSummaryDTO | null> {
  const access = practitionerAccess(b, settings, now);
  if (access === "NONE" || !can(actor, "booking.read.assigned", bookingResource(b, access))) {
    return null;
  }
  const summary: PractitionerBookingSummaryDTO = {
    id: b.id,
    reference: formatReferenceCode(b.referenceCode),
    status: b.status,
    serviceName: serviceNameOf(b),
    preferredDate: dbDateToString(b.preferredDate),
    arrivalWindowStart: b.arrivalWindowStart,
    arrivalWindowEnd: b.arrivalWindowEnd,
    visitDetails: null,
  };
  if (!can(actor, "customerContact.read", bookingResource(b, access))) return summary;

  await writeAudit(db, actor, {
    action: "booking.view_contact",
    targetType: "Booking",
    targetId: b.id,
    metadata: { audience: "PRACTITIONER" },
  });
  summary.visitDetails = {
    patientName: b.patientName ?? b.contactName,
    patientAgeBand: b.patientAgeBand,
    contactMobileE164: b.contactMobileE164,
    addressLine: fieldCipher.decrypt(b.addressLineEnc, ENC.addressLine),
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
  return toPractitionerDTO(actor, b, await loadSettings(), now);
}

/** PRACTITIONER only. Their assigned bookings, newest arrival window first. */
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
    const dto = await toPractitionerDTO(actor, b, settings, now);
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
