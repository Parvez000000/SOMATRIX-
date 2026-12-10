/**
 * Practitioner eligibility for a booking (CLAUDE.md "Hard rules"). Pure, so
 * every rule is unit tested without a database. The repository
 * (src/server/repositories/eligibility.ts) loads the facts and calls this.
 *
 * A practitioner may be assigned only if ALL are true:
 *   - account active;
 *   - practitioner status VERIFIED (so not applied, under review or suspended);
 *   - identity verified;
 *   - approved for the booking's service (approval not revoked);
 *   - covers the booking's pin code;
 *   - every required credential is verified and has not expired (on the
 *     later of today and the visit date);
 *   - no overlapping assigned visit (arrival window plus travel buffer on
 *     both sides);
 *   - the customer's practitioner-sharing consent is recorded;
 *   - the practitioner agreed that their name and verified credentials may
 *     be shown to customers (the customer sees them before confirming).
 *
 * Availability (weekly rules and exceptions) is reported but does not block:
 * a representative may agree an extra visit with the practitioner by phone.
 */
import type { PractitionerStatus, UserStatus } from "@/generated/prisma/enums";
import { istDateString, istMinuteOfDay, weekdayOf } from "@/lib/utils/time";

export const INELIGIBLE_REASONS = {
  NO_SERVICE_CHOSEN: "No service is set on this request yet.",
  SERVICE_NOT_OFFERED: "This service is not offered.",
  NO_SHARING_CONSENT: "The customer has not agreed to share details with a practitioner yet.",
  ACCOUNT_NOT_ACTIVE: "Practitioner account is not active.",
  NOT_VERIFIED: "Practitioner is not verified.",
  IDENTITY_NOT_VERIFIED: "Identity is not verified.",
  NOT_APPROVED_FOR_SERVICE: "Not approved for this service.",
  DOES_NOT_COVER_PIN: "Does not cover this pin code.",
  CREDENTIAL_EXPIRED: "A required credential has expired or expires before the visit.",
  CREDENTIAL_NOT_VERIFIED: "A required credential is not verified.",
  OVERLAPPING_VISIT: "Has another visit at an overlapping time (travel buffer included).",
  NO_DISPLAY_CONSENT: "Has not agreed that their name and credentials may be shown to customers.",
} as const;

export type IneligibleReason = keyof typeof INELIGIBLE_REASONS;

export type AvailabilityMatch = "AVAILABLE" | "UNAVAILABLE" | "NOT_SET";

export interface CredentialFacts {
  isRequired: boolean;
  verifiedAt: Date | null;
  /** YYYY-MM-DD, valid through this date. */
  expiresAt: string | null;
}

export interface PractitionerFacts {
  userStatus: UserStatus;
  status: PractitionerStatus;
  identityVerifiedAt: Date | null;
  displayConsentAt: Date | null;
  /** Service ids with an approval that is not revoked. */
  approvedServiceIds: readonly string[];
  pinCodes: readonly string[];
  credentials: readonly CredentialFacts[];
  /** Arrival windows of other visits assigned to this practitioner. */
  busyWindows: readonly { start: Date; end: Date }[];
}

export interface BookingFacts {
  serviceId: string | null;
  /** True when the service is blocked by the wet cupping guard. */
  serviceExcluded: boolean;
  pinCode: string;
  windowStart: Date;
  windowEnd: Date;
  practitionerShareConsentAt: Date | null;
}

export interface EligibilityOptions {
  travelBufferMinutes: number;
  now: Date;
}

/** The latest date a required credential must still be valid on. */
function mustBeValidOn(booking: BookingFacts, now: Date): string {
  const today = istDateString(now);
  const visit = istDateString(booking.windowEnd);
  return visit > today ? visit : today;
}

/** True when the credential has expired as of `date` (both YYYY-MM-DD). */
export function isExpiredOn(expiresAt: string | null, date: string): boolean {
  return expiresAt !== null && expiresAt < date;
}

export function overlaps(
  a: { start: Date; end: Date },
  b: { start: Date; end: Date },
  bufferMinutes: number,
): boolean {
  const pad = bufferMinutes * 60_000;
  return a.start.getTime() < b.end.getTime() + pad && a.end.getTime() > b.start.getTime() - pad;
}

/** Every reason the practitioner cannot be assigned. Empty means eligible. */
export function ineligibleReasons(
  booking: BookingFacts,
  p: PractitionerFacts,
  opts: EligibilityOptions,
): IneligibleReason[] {
  const reasons: IneligibleReason[] = [];
  if (!booking.serviceId) reasons.push("NO_SERVICE_CHOSEN");
  else if (booking.serviceExcluded) reasons.push("SERVICE_NOT_OFFERED");
  if (!booking.practitionerShareConsentAt) reasons.push("NO_SHARING_CONSENT");
  if (p.userStatus !== "ACTIVE") reasons.push("ACCOUNT_NOT_ACTIVE");
  if (p.status !== "VERIFIED") reasons.push("NOT_VERIFIED");
  if (!p.identityVerifiedAt) reasons.push("IDENTITY_NOT_VERIFIED");
  if (booking.serviceId && !p.approvedServiceIds.includes(booking.serviceId)) {
    reasons.push("NOT_APPROVED_FOR_SERVICE");
  }
  if (!p.pinCodes.includes(booking.pinCode)) reasons.push("DOES_NOT_COVER_PIN");
  const validOn = mustBeValidOn(booking, opts.now);
  const required = p.credentials.filter((c) => c.isRequired);
  if (required.some((c) => isExpiredOn(c.expiresAt, validOn))) reasons.push("CREDENTIAL_EXPIRED");
  if (required.some((c) => c.verifiedAt === null)) reasons.push("CREDENTIAL_NOT_VERIFIED");
  const window = { start: booking.windowStart, end: booking.windowEnd };
  if (p.busyWindows.some((w) => overlaps(window, w, opts.travelBufferMinutes))) {
    reasons.push("OVERLAPPING_VISIT");
  }
  if (!p.displayConsentAt) reasons.push("NO_DISPLAY_CONSENT");
  return reasons;
}

// ------------------------------------------------------------------ availability (informational)

export interface WeeklyRuleFacts {
  weekday: number;
  startMinute: number;
  endMinute: number;
  /** YYYY-MM-DD or null. */
  validFrom: string | null;
  validUntil: string | null;
}

export interface ExceptionFacts {
  /** YYYY-MM-DD */
  date: string;
  kind: "UNAVAILABLE" | "EXTRA_AVAILABLE";
  /** Null start and end mean the whole day. */
  startMinute: number | null;
  endMinute: number | null;
}

const covers = (s: number | null, e: number | null, from: number, to: number) =>
  s === null || e === null ? true : s <= from && e >= to;
const touches = (s: number | null, e: number | null, from: number, to: number) =>
  s === null || e === null ? true : s < to && e > from;

/**
 * Whether the arrival window (on one Asia/Kolkata day) falls inside the
 * practitioner's availability. An UNAVAILABLE exception that touches the
 * window wins; then an EXTRA_AVAILABLE exception or a weekly rule that covers
 * it. With no rules or exceptions at all the answer is NOT_SET.
 */
export function availabilityFor(
  window: { start: Date; end: Date },
  rules: readonly WeeklyRuleFacts[],
  exceptions: readonly ExceptionFacts[],
): AvailabilityMatch {
  if (rules.length === 0 && exceptions.length === 0) return "NOT_SET";
  const date = istDateString(window.start);
  const from = istMinuteOfDay(window.start);
  const endDate = istDateString(window.end);
  const to = endDate === date ? istMinuteOfDay(window.end) || 1440 : 1440;
  const today = exceptions.filter((x) => x.date === date);
  if (
    today.some((x) => x.kind === "UNAVAILABLE" && touches(x.startMinute, x.endMinute, from, to))
  ) {
    return "UNAVAILABLE";
  }
  if (
    today.some((x) => x.kind === "EXTRA_AVAILABLE" && covers(x.startMinute, x.endMinute, from, to))
  ) {
    return "AVAILABLE";
  }
  const weekday = weekdayOf(date);
  const ok = rules.some(
    (r) =>
      r.weekday === weekday &&
      (r.validFrom === null || r.validFrom <= date) &&
      (r.validUntil === null || r.validUntil >= date) &&
      r.startMinute <= from &&
      r.endMinute >= to,
  );
  return ok ? "AVAILABLE" : "UNAVAILABLE";
}
