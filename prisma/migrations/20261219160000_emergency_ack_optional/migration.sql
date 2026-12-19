-- The "not an emergency service" acknowledgement is no longer collected on the
-- request form (founder decision, 2026-12-19). Older requests keep their value.
ALTER TABLE "Booking" ALTER COLUMN "emergencyAckAt" DROP NOT NULL;
