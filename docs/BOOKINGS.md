# Visit requests and tracking (Part 6)

## Request form (`/book`)

Three steps, one server action (`src/app/(public)/book/actions.ts`). Each step is checked on the server with a
strict Zod schema (`src/server/bookings/requestSchema.ts`) before the next step opens; earlier answers travel
in hidden fields. Step 2 also checks the pin code against coverage (live in the browser through
`/api/coverage-check`, and again on the server). The last step sends everything to
`createBookingRequest` in `src/server/services/bookingService.ts`.

`createBookingRequest`: rate limit (IP) -> bot check (Turnstile from Part 11) -> strict validation -> rate
limit (mobile hash) -> `insertBookingRequest` (repository), which in one transaction:

1. takes an advisory lock on the mobile number (so the open-request limit holds under concurrent submits);
2. re-checks coverage, that the service is publicly listed (`publicServiceWhere`) and the wet cupping guard;
3. refuses a 4th open request for the same mobile;
4. sets the staff flags: possibleDuplicate, possibleUrgent (setting `urgentKeywords`), serviceNotOffered;
5. encrypts address, landmark, access instructions, concern text, existing condition and accessibility needs;
6. creates the booking as REQUEST_RECEIVED with a random reference, a CREATED BookingEvent and ConsentRecords
   (CONTACT, PRIVACY_NOTICE, EMERGENCY_ACK, CHARGE_RULES, and when given PRACTITIONER_SHARE and
   GUARDIAN_DECLARATION) with the notice versions.

Flags never reject a request.

## Tracking

- Guests: `/track`, reference AND mobile number. Rate limited by IP and by reference. Wrong code, wrong mobile
  and unknown request give the same answer. A match sets `__Host-somatrix_track`, an HMAC-signed grant for that
  one booking that expires after 30 minutes (`src/lib/security/trackingGrant.ts`).
- Signed-in customers: `/account` and `/account/requests/[id]`, own bookings only, after email verification.
- Both use `TrackingBookingDTO`, which has no field for the address, contact details or health text.
  Practitioner (name and verified credentials marked showToCustomers) from PRACTITIONER_ASSIGNED; arrival
  window, fee and payment instructions from CONFIRMED.

## Change requests

From tracking, customers can ask to cancel or reschedule. This creates a ChangeRequest (with the status at that
moment) and a CHANGE_REQUESTED event, never a status change. The page shows beforehand whether a charge may
apply (`src/server/bookings/charges.ts`, settings `cancellationChargePaise`, `rescheduleChargePaise`,
`chargeFromStatus`). A representative applies it in Part 7.
