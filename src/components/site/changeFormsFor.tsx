import type { FormAction } from "@/components/forms/Form";
import { formatRupees } from "@/lib/utils/money";
import { preferredDateRange } from "@/server/bookings/requestSchema";
import type { TrackingBookingDTO } from "@/server/dto/booking";

import { ChangeRequestForms } from "./ChangeRequestForms";

/** The cancel / reschedule forms for a tracked booking, with the charge that applies now. */
export function changeFormsFor(
  b: TrackingBookingDTO,
  action: FormAction,
  now: Date,
  bookingId?: string,
) {
  const { min, max } = preferredDateRange(now);
  return (
    <ChangeRequestForms
      action={action}
      bookingId={bookingId}
      cancelCharge={b.chargeIfCancelPaise > 0 ? formatRupees(b.chargeIfCancelPaise) : null}
      rescheduleCharge={
        b.chargeIfReschedulePaise > 0 ? formatRupees(b.chargeIfReschedulePaise) : null
      }
      cancelOpen={b.openChangeRequests.some((c) => c.type === "CANCEL")}
      rescheduleOpen={b.openChangeRequests.some((c) => c.type === "RESCHEDULE")}
      dateMin={min}
      dateMax={max}
    />
  );
}
