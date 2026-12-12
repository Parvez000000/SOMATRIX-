-- Part 9: receipts, feedback, follow-up requests and privacy rights.
-- AlterEnum
ALTER TYPE "DataRequestType" ADD VALUE 'WITHDRAW_CONTACT';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "anonymisedAt" TIMESTAMP(3),
ADD COLUMN     "sensitiveErasedAt" TIMESTAMP(3),
ALTER COLUMN "contactMobileE164" DROP NOT NULL,
ALTER COLUMN "addressLineEnc" DROP NOT NULL;

-- AlterTable (the plain comment column was never written before Part 9)
ALTER TABLE "Feedback" DROP COLUMN "comment",
ADD COLUMN     "commentEnc" TEXT;

-- CreateIndex
CREATE INDEX "Booking_followUpOfBookingId_idx" ON "Booking"("followUpOfBookingId");


-- The address may be missing only once the sensitive fields were erased, and the
-- mobile number only once the booking was anonymised.
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_address_or_erased" CHECK (
  "addressLineEnc" IS NOT NULL OR "sensitiveErasedAt" IS NOT NULL
);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_mobile_or_anonymised" CHECK (
  "contactMobileE164" IS NOT NULL OR "anonymisedAt" IS NOT NULL
);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_anonymised_means_erased" CHECK (
  "anonymisedAt" IS NULL OR "sensitiveErasedAt" IS NOT NULL
);

-- BookingEvent stays append-only, with one exception: an erasure may clear the
-- encrypted staff note (and nothing else). The app role still has no UPDATE
-- privilege on the table; it can only call the function below, which runs as
-- the table owner and touches only "noteEnc".
CREATE OR REPLACE FUNCTION somatrix_booking_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW."noteEnc" IS NULL
     AND OLD."noteEnc" IS NOT NULL
     AND (to_jsonb(NEW) - 'noteEnc') = (to_jsonb(OLD) - 'noteEnc') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$;
DROP TRIGGER "BookingEvent_append_only" ON "BookingEvent";
CREATE TRIGGER "BookingEvent_append_only" BEFORE UPDATE OR DELETE ON "BookingEvent"
  FOR EACH ROW EXECUTE FUNCTION somatrix_booking_event_guard();

CREATE FUNCTION somatrix_erase_booking_event_notes(target uuid) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  n integer;
BEGIN
  UPDATE "BookingEvent" SET "noteEnc" = NULL WHERE "bookingId" = target AND "noteEnc" IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION somatrix_erase_booking_event_notes(uuid) FROM PUBLIC;
