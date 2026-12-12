-- Part 7: operations panel.
ALTER TYPE "BookingEventType" ADD VALUE 'COMMUNICATION_LOGGED';
ALTER TYPE "BookingEventType" ADD VALUE 'SERVICE_SET';

-- A short, optional staff note on each workflow step, encrypted with the field cipher.
ALTER TABLE "BookingEvent" ADD COLUMN "noteEnc" TEXT;

-- The queue lists open requests oldest first, and the change request inbox lists open requests.
CREATE INDEX "Booking_open_queue" ON "Booking" ("createdAt")
  WHERE "status" NOT IN ('COMPLETED', 'CANCELLED');
