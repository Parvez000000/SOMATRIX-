# Services, coverage and practitioner records (Part 5)

## Which services the public sees

One function, `getPublicServices()` in `src/server/repositories/services.ts`, decides it for the
services page, the booking form (Part 6) and the representative's service dropdown (Part 7).
`createBookingRequest` re-checks the chosen service with the same rule at the moment of booking.

A service is public when it is active AND (its rule is ALWAYS, OR at least one qualifying
practitioner holds a non-revoked approval for it). A qualifying practitioner:

- has an ACTIVE account and VERIFIED practitioner status (so not suspended);
- has a verified identity;
- has no required credential that is expired or unverified;
- covers at least one active coverage pin code.

Wet cupping can never be public: the guard runs on every service write, on approvals and again on
the result list.

## Coverage

- `checkCoverage(pinCode)` answers only `{ covered, locality }`. `COVERAGE_MODE=block` (the only
  mode) refuses booking requests outside active coverage.
- Admin page `/admin/coverage`: CSV import (preview, then confirm; the server re-validates the file
  on confirm and saves nothing if any row is wrong), add one pin code, deactivate or reactivate,
  search. No pin codes are seeded.
- CSV columns: `pin_code,locality,city_or_district`. Limits: 256 KB, 2000 rows, 80 characters per
  text value. Values starting with `= + - @` are stored with a leading apostrophe so they stay
  inert if the list is ever opened in a spreadsheet. Nothing in the file is evaluated.

## Practitioner records

- Admin pages `/admin/practitioners` and `/admin/practitioners/<id>`: start a record for an invited
  practitioner account, profile (display name, plain-text bio, photo, display consent),
  credentials, document uploads, service approvals with scope notes, service area, availability
  and status.
- Status flow: APPLIED -> UNDER_REVIEW -> VERIFIED -> SUSPENDED -> UNDER_REVIEW. Marking VERIFIED
  needs a fresh two-step code, a verified identity credential, a verified qualification and every
  required credential verified and in date. Nobody verifies their own record.
- Changing what a credential says (type, title, issuer, number or dates) clears its verification,
  so a renewal must be verified again.
- Practitioners (`/practitioner/profile`) see only their own record and change only their bio,
  photo, display consent and availability. Asking for another practitioner's record or document
  answers "not found".
- Representatives (`/ops/practitioners`) and admins can edit any practitioner's availability. Every
  availability change is in the audit log with who made it and what changed.

## Eligibility for assignment

`getEligiblePractitioners(actor, bookingId)` in `src/server/repositories/eligibility.ts` returns
every practitioner with `eligible` and the reasons they are not, applying the CLAUDE.md hard rules
(`src/server/practitioners/eligibility.ts`, unit tested). Required credentials must be valid on the
later of today and the visit date. Overlap uses the arrival window (or the preferred slot while no
window is set) plus `travelBufferMinutes` on both sides, against visits that are
PRACTITIONER_ASSIGNED, CONFIRMED or VISIT_IN_PROGRESS. Availability is reported but does not block.

## Credential expiry job

`POST /api/cron/credential-expiry` with `Authorization: Bearer <CRON_SECRET>` (compared in constant
time; anything else answers 404). Run it daily, for example at 06:00 India time. It flags
credentials expiring within 30 days (shown to admins under "Credentials to renew") and those that
have expired, and clears a practitioner's identity verification when their identity credential
expires. Eligibility does not depend on the job: expiry dates are checked directly.

## File storage

- `src/lib/providers/storage.ts`: S3-compatible private bucket (AWS Signature Version 4, written
  with node:crypto, tested against the AWS example). `STORAGE_REGION` defaults to `auto`.
  Development without keys writes to the gitignored `.dev-storage/`; tests keep files in memory.
- `src/server/storage`: at most 5 MB; only PDF, JPG and PNG, checked by magic bytes, and the
  claimed type and extension must agree with the content. Object names are random
  (`cred/<32 hex>.pdf`); the uploaded file name is never used.
- Viewing: `/api/files/credential/<id>/<n>` and `/api/files/photo/<practitionerId>` authenticate,
  authorize (ADMIN, or the owning practitioner), write the view to the audit log, then redirect to
  a presigned URL that expires in 5 minutes. PDFs download as attachments.
- The bucket must block all public access and should have no CORS rules (the browser only follows
  the presigned redirect).
