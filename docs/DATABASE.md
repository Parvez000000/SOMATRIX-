# SOMATRIX: database

PostgreSQL with Prisma 7 (the `prisma-client` generator and the `@prisma/adapter-pg` driver). The schema is
`prisma/schema.prisma`. The first migration is `prisma/migrations/*_init`, and it ends with hand-written SQL for
the constraints Prisma cannot express.

## What protects the data

| Control                                                                                                                                                                                                                                                                                                                                    | Where                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| The app connects with a least-privilege role (`somatrix_app`) that can read and write rows, but cannot create, alter, drop or truncate tables                                                                                                                                                                                              | `scripts/db/roles.sql`, `scripts/db/app-grants.sql`                                                     |
| Migrations run with a separate role (`somatrix_migrator`) that owns the schema. It is not a superuser either                                                                                                                                                                                                                               | `prisma.config.ts` reads `MIGRATION_DATABASE_URL`. The app never reads it                               |
| The app refuses to start outside development if its role is a superuser, can create databases or roles, can create tables, owns tables, or its own connection is not using TLS (checked on the app's socket, because some providers end TLS at a proxy)                                                                                    | `src/server/repositories/dbPrivileges.ts`, called from `src/instrumentation.ts`                         |
| TLS is required outside development (`sslmode=verify-full`, `require` or `verify-ca` in `DATABASE_URL`), and the app may not log in as `postgres`                                                                                                                                                                                          | `src/lib/env.schema.ts`                                                                                 |
| `AuditLog` and `BookingEvent` are append-only. The app role has no UPDATE, DELETE or TRUNCATE on them, and a trigger blocks UPDATE and DELETE for every role, owner included                                                                                                                                                               | migration SQL, `app-grants.sql`                                                                         |
| Sensitive text (address, landmark, access instructions, concern text, existing condition, accessibility needs, communication notes, visit notes, contact messages, staff task notes, data request details, admin notes, staff TOTP secrets) is encrypted with AES-256-GCM. The key id is stored with the ciphertext so keys can be rotated | `src/lib/security/crypto.ts` (fields end in `Enc`)                                                      |
| Wet cupping / hijama can never be stored as a service. A CHECK constraint repeats the code guard                                                                                                                                                                                                                                           | migration SQL, `src/server/services/serviceGuard.ts`                                                    |
| CHECK constraints on pin codes, mobile numbers (E.164 +91), lowercase emails, reference code format, rating 1 to 5, non-negative paise, fee min ≤ max, arrival window order, availability minutes, waiver needs a reason and an admin, consent subject                                                                                     | migration SQL                                                                                           |
| Unsafe raw SQL (`$queryRawUnsafe`, `$executeRawUnsafe`, `Prisma.raw`) is banned                                                                                                                                                                                                                                                            | ESLint `no-restricted-syntax` and `scripts/check-unsafe-sql.mjs` (both run by `npm run lint` and in CI) |
| UI and route handlers cannot import the Prisma client. They must call `src/server/repositories`                                                                                                                                                                                                                                            | ESLint `no-restricted-imports`                                                                          |
| Every repository function takes an `actor` and scopes its queries by it. Functions return DTOs, never rows                                                                                                                                                                                                                                 | `src/server/repositories`, `src/server/dto`                                                             |
| Every staff view of a customer's address or mobile number is written to the audit log                                                                                                                                                                                                                                                      | `src/server/repositories/bookings.ts`                                                                   |
| Query logging is off, because queries can carry personal data                                                                                                                                                                                                                                                                              | `src/server/db.ts`                                                                                      |

## Indexes

Beyond primary keys and unique columns (`User.email`, `Booking.referenceCode`, `Booking.guestAccessTokenHash`,
token hashes, `CoverageArea.pinCode`, `Service.slug`, `Concern.slug`):

- `Booking(status, createdAt)`: operations queues.
- `Booking(pinCode)`: coverage reports.
- `Booking(userId, createdAt)`: a customer's own bookings.
- `Booking(assignedPractitionerId, arrivalWindowStart, arrivalWindowEnd)`: a practitioner's visits and overlap checks.
- `Booking(contactMobileE164, createdAt)`: duplicate detection.
- `PractitionerCoverage(pinCode)`, `ServiceApproval(serviceId, revokedAt)`: finding eligible practitioners.
- A partial unique index allows only one non-revoked approval per practitioner and service.
- `AuditLog(targetType, targetId, createdAt)`, `AuditLog(actorUserId, createdAt)`, `BookingEvent(bookingId, createdAt)`.

## Hosting steps (production and staging)

1. **Provider and region.** Use a managed PostgreSQL 16 or later in an India region (for example Mumbai or Hyderabad).
   Turn on automated daily backups, point-in-time recovery and encryption at rest. NEEDS CONFIRMATION: the founders
   choose the provider.
2. **No public access.** Create the database on a private network (VPC or private networking). Turn off the public
   endpoint. If the host cannot do private networking with the app platform, allow only the app platform's fixed
   outbound IPs, never `0.0.0.0/0`. Do not expose port 5432 to the internet.
3. **TLS.** Require TLS on the server (most managed providers enforce it). Use `sslmode=verify-full` in both
   connection strings, and install the provider's CA certificate where the driver needs it.
4. **Roles.** As the provider's admin user, run once:
   ```sh
   psql "$ADMIN_DATABASE_URL" -v db=somatrix -f scripts/db/roles.sql
   ```
   Then set the passwords interactively, so they are never written to a file or shell history:
   ```
   \password somatrix_migrator
   \password somatrix_app
   ```
   Some providers refuse `\password` because they need the password in plain text (Neon is one). There, run
   `ALTER ROLE somatrix_app PASSWORD '…'` (and the same for `somatrix_migrator`) in `psql` instead.
   The admin user needs to be able to create roles, but does not have to be a superuser.
   Store the provider's admin credentials in a password manager. They are not used by the app or CI.
5. **Connection strings.**
   - App runtime: `DATABASE_URL=postgresql://somatrix_app:…@host:5432/somatrix?sslmode=verify-full`
   - Release step only: `MIGRATION_DATABASE_URL=postgresql://somatrix_migrator:…@host:5432/somatrix?sslmode=verify-full`

   Put them in the hosting platform's secret store. The app runtime must not be given `MIGRATION_DATABASE_URL`.

6. **Migrations.** In a release step (a CI job or one-off task, before the new app version takes traffic), run:
   ```sh
   npm run db:migrate     # prisma migrate deploy && apply scripts/db/app-grants.sql
   ```
   Then, the first time only: `npm run db:seed`, followed by `npm run create-admin` from a trusted terminal.
7. **Check.** Start the app. With `APP_ENV` set to staging or production it refuses to start and lists the problems
   if the role or connection is not hardened.
8. **Pooling.** When using a connection pooler (for example PgBouncer), keep its user as `somatrix_app`, and point
   migrations at the direct (non-pooled) endpoint.

## Local development

```sh
# Once, as the local superuser:
createdb somatrix
psql -d somatrix -v db=somatrix -f scripts/db/roles.sql
psql -d somatrix -c "\password somatrix_migrator" -c "\password somatrix_app"

# Put DATABASE_URL (somatrix_app) and MIGRATION_DATABASE_URL (somatrix_migrator) in .env.local, then:
npm run db:migrate
APP_ENV=development npm run db:seed   # adds two "Sample Practitioner" records in development only
npm run create-admin
```

To change the schema, use `npm run db:migrate:dev -- --name <change>` with a `MIGRATION_DATABASE_URL` that can create
a shadow database (locally, the superuser). Review the generated SQL before committing it.

## Tests

`npm test` runs unit tests always. Database tests (`tests/db`) run when `TEST_ADMIN_DATABASE_URL` points at a
**throwaway** Postgres superuser. They drop and recreate `somatrix_test`, run `roles.sql`, `prisma migrate deploy`
as `somatrix_migrator` and `app-grants.sql`. They then run the repositories as `somatrix_app`, so the
least-privilege grants are tested for real. CI provides a Postgres 16 service, and there these tests are required.

## Key rotation (field encryption)

1. Generate a new key: `openssl rand -base64 32`.
2. Move the current key into `FIELD_ENCRYPTION_OLD_KEYS` as `oldId:oldKey`. Set `FIELD_ENCRYPTION_KEY` and a new
   `FIELD_ENCRYPTION_KEY_ID`. New writes use the new key, and old rows still decrypt.
3. Re-encrypting old rows is a future job (TODO in docs/PROGRESS.md). `FieldCipher.needsRotation()` finds them.
   Remove the old key only after that job has finished.

## Data model notes

- **Customer view.** Booking statuses use the exact labels from CLAUDE.md. Customers are never told "confirmed" until
  the status is CONFIRMED.
- **Charges.** `ChangeRequest.statusAtRequest` records the booking status when a customer asked to cancel or
  reschedule. A charge applies only when that status is at or after `chargeFromStatus` and the change was
  `initiatedBy = CUSTOMER`. The amount is copied from Settings into `CustomerCharge.amountPaise`.
- **Customer acceptance.** `Booking.customerAcceptedPractitionerId` ties the customer's acceptance to one
  practitioner. When the practitioner is re-assigned, the earlier acceptance no longer counts.
- **Availability times.** Weekly availability rules store Asia/Kolkata wall-clock minutes, because they describe
  local working hours. Every instant (timestamps, arrival windows) is stored in UTC.
- **Preferred time.** The preferred time is a slot: Morning 08:00 to 12:00, Afternoon 12:00 to 16:00, Evening 16:00
  to 20:00 IST.
- **Erasure.** Data erasure requests (Part 9) will anonymise bookings rather than delete them, because
  `BookingEvent` is append-only and references the booking.
