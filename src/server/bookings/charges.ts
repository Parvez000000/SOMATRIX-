/**
 * Which cancellation or rescheduling charge would apply to a customer's
 * request, decided by the booking status at the moment they ask
 * (CLAUDE.md "Money and policies"). A representative applies the change and
 * the charge later; this only tells the customer in advance. Charge rules are
 * NEEDS CONFIRMATION by the founders. Pure, so it is unit tested.
 */
import type { BookingStatus } from "@/generated/prisma/enums";

export type ChangeType = "CANCEL" | "RESCHEDULE";

/** How far along the normal path a status is. RESCHEDULED goes back before confirmation. */
const RANK: Record<BookingStatus, number> = {
  REQUEST_RECEIVED: 0,
  AWAITING_CUSTOMER_CALL: 1,
  AVAILABILITY_CHECKED: 2,
  RESCHEDULED: 2,
  PRACTITIONER_ASSIGNED: 3,
  CONFIRMED: 4,
  VISIT_IN_PROGRESS: 5,
  COMPLETED: 6,
  CANCELLED: 6,
};

/** A customer may ask to cancel or reschedule only before the visit starts. */
export const CHANGEABLE_STATUSES: readonly BookingStatus[] = [
  "REQUEST_RECEIVED",
  "AWAITING_CUSTOMER_CALL",
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "RESCHEDULED",
];

export function canRequestChange(status: BookingStatus): boolean {
  return CHANGEABLE_STATUSES.includes(status);
}

export interface ChargeSettings {
  cancellationChargePaise: number;
  rescheduleChargePaise: number;
  chargeFromStatus: BookingStatus;
}

/** The charge in paise that may apply if the customer asks now (0 = no charge). */
export function chargeForCustomerChange(
  type: ChangeType,
  status: BookingStatus,
  s: ChargeSettings,
): number {
  if (!canRequestChange(status)) return 0;
  if (RANK[status] < RANK[s.chargeFromStatus]) return 0;
  return type === "CANCEL" ? s.cancellationChargePaise : s.rescheduleChargePaise;
}

/**
 * The charge to create when a representative APPLIES a change request
 * (Part 7). Only a customer-initiated request can carry a charge, and the
 * charge is decided by the status saved when the customer asked
 * (`statusAtRequest`), never by the status when it is applied. Staff
 * cancellations and reschedules never come through here, so they never
 * create a charge.
 */
export function chargeForChangeRequest(
  cr: { type: ChangeType; initiatedBy: "CUSTOMER" | "SOMATRIX"; statusAtRequest: BookingStatus },
  s: ChargeSettings,
): number {
  if (cr.initiatedBy !== "CUSTOMER") return 0;
  return chargeForCustomerChange(cr.type, cr.statusAtRequest, s);
}
