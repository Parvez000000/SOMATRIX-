/**
 * Practitioner visibility window (CLAUDE.md "Visibility window for
 * practitioners"). Pure, so it can be unit tested without a database.
 *
 * An assigned practitioner may see the customer's address, access
 * instructions, mobile number, concern and relevant condition only:
 *   - after the customer's practitioner-sharing consent is recorded, and
 *   - while the booking is CONFIRMED, VISIT_IN_PROGRESS or COMPLETED, and
 *   - from `visibilityHoursBefore` before the arrival window starts until
 *     `visibilityHoursAfter` after the later of the window end and the
 *     completion time. While the visit is in progress it stays visible.
 * Outside the window they see only service, date and status. Before consent
 * they see nothing at all.
 */
import type { BookingStatus } from "@/generated/prisma/enums";

const HOUR_MS = 60 * 60 * 1000;
const CONTACT_STATUSES: readonly BookingStatus[] = ["CONFIRMED", "VISIT_IN_PROGRESS", "COMPLETED"];

export type PractitionerAccess = "NONE" | "SUMMARY" | "FULL";

export interface VisibilityInput {
  status: BookingStatus;
  practitionerShareConsentAt: Date | null;
  arrivalWindowStart: Date | null;
  arrivalWindowEnd: Date | null;
  completedAt: Date | null;
}

export interface VisibilitySettings {
  visibilityHoursBefore: number;
  visibilityHoursAfter: number;
}

/** Caller must already have checked that the practitioner is the one assigned. */
export function practitionerAccess(
  booking: VisibilityInput,
  settings: VisibilitySettings,
  now: Date,
): PractitionerAccess {
  if (!booking.practitionerShareConsentAt) return "NONE";
  if (!CONTACT_STATUSES.includes(booking.status)) return "SUMMARY";
  if (!booking.arrivalWindowStart || !booking.arrivalWindowEnd) return "SUMMARY";
  if (booking.status === "VISIT_IN_PROGRESS") return "FULL";

  const opens = booking.arrivalWindowStart.getTime() - settings.visibilityHoursBefore * HOUR_MS;
  const anchor = Math.max(
    booking.arrivalWindowEnd.getTime(),
    booking.completedAt?.getTime() ?? Number.NEGATIVE_INFINITY,
  );
  const closes = anchor + settings.visibilityHoursAfter * HOUR_MS;
  const t = now.getTime();
  return t >= opens && t <= closes ? "FULL" : "SUMMARY";
}
