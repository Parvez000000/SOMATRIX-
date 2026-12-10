-- Part 6: booking requests and tracking.

-- A parent or guardian declaration, recorded when the visit is for someone under 18.
ALTER TYPE "ConsentType" ADD VALUE 'GUARDIAN_DECLARATION';

-- At most one open change request of each type per booking (a customer cannot
-- pile up cancellation or rescheduling requests).
CREATE UNIQUE INDEX "ChangeRequest_one_open_per_type"
  ON "ChangeRequest" ("bookingId", "type")
  WHERE "status" = 'OPEN';
