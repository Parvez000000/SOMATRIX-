-- Row-level privileges for the app role. Idempotent. Run as somatrix_migrator
-- after every `prisma migrate deploy` (npm run db:migrate does both).

GRANT USAGE ON SCHEMA public TO somatrix_app;

-- Read and write rows on application tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO somatrix_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO somatrix_app;

-- History tables are append-only for the app (a trigger also blocks changes).
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog", "BookingEvent" FROM somatrix_app;

-- The app has no business with migration history.
REVOKE ALL ON "_prisma_migrations" FROM somatrix_app;

-- Never allow the app to change table structure or ownership.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM somatrix_app;

-- Part 9: erasing the encrypted staff notes of a booking's history goes through this
-- owner function (the app still cannot UPDATE BookingEvent itself).
GRANT EXECUTE ON FUNCTION somatrix_erase_booking_event_notes(uuid) TO somatrix_app;

-- Part 14: the wet cupping CHECK constraint calls this (it only reads its argument).
GRANT EXECUTE ON FUNCTION somatrix_is_wet_cupping(text) TO somatrix_app;
