# Practitioner portal and visit completion (Part 8)

`/practitioner` is for PRACTITIONER accounts only. Every page calls `requireRoleOrLogin(["PRACTITIONER"])`, and
every action (`src/app/practitioner/actions.ts`) runs `runFormAction` with `roles: ["PRACTITIONER"]`. The
repository (`src/server/repositories/visits.ts`) then finds the practitioner's own VERIFIED profile (active
account) and loads a booking only if it is assigned to that profile AND practitioner-sharing consent is recorded.
Anything else is a 404, so a practitioner cannot learn that another booking exists, whether they try a URL or
call an action directly. `tests/unit/staffAreas.test.ts` checks every page and action file.

## Pages

- **My visits** (`/practitioner`): assigned bookings as summaries only (service, date, arrival window, status and
  whether details can be opened now). The list never carries customer details.
- **One visit** (`/practitioner/visits/[id]`): inside the visibility window (Part 2 rule in
  `src/server/authz/visibility.ts`: from Confirmed, 24 h before the window until 12 h after the later of window
  end and completion, always while in progress) it shows the customer's name, age group, mobile number (tap to
  call), address, landmark, access instructions, concern, relevant condition and accessibility needs. Each
  opening writes `booking.view_contact`. "Open in maps" is a Google Maps search URL built on the server
  (`mapsSearchUrl`), opened with `target="_blank" rel="noopener noreferrer"`. Nothing is embedded. The quoted fee
  of this visit is shown from Confirmed so the practitioner knows what to collect.
- **My availability** (`/practitioner/availability`): weekly rules and exceptions (Part 5 editor).
- **My profile and credentials** (`/practitioner/profile`): read-only except bio, photo and display consent.

Practitioners never see other customers, other practitioners' visits, fees of other bookings, representative
notes, communication logs or the audit log: no DTO they receive has a field for them.

## Visit flow

Both steps go through the one transition table (`START_VISIT`, `COMPLETE_VISIT` in
`src/server/bookings/transitions.ts`) via `moveStatus`, in a transaction that locks the booking row, and write
BookingEvents. Time limits and the completion form are pure (`src/server/bookings/visitFlow.ts`).

| Step     | From              | To                | Rules                                                                                                                                                                                                                                                                                                                                  |
| -------- | ----------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start    | Confirmed         | Visit in progress | Assigned practitioner; suitability tick; from `startVisitMinutesBefore` (60) before the window until `startVisitHoursAfter` (2) after it ends; still approved for the booked service. Event metadata `suitabilityConfirmed: true`.                                                                                                     |
| Complete | Visit in progress | Completed         | Until `completeVisitHoursAfter` (24, decision of 2026-12-12) after the window ends. Outcome; reason (encrypted) required for "not suitable, referred onward" and "other"; delivered service required for "service provided" and must be one the practitioner is approved for (not revoked, active, never wet cupping); payment record. |

The payment record (`VisitPayment`) is either a collected payment (amount in rupees converted to paise, method
cash / UPI / other, time in India time, short reference) or "no payment collected" with a reason (amount 0). A
CHECK constraint enforces one or the other. The amount is only stored for reconciliation; there is no card data
anywhere. A `PAYMENT_RECORDED` BookingEvent is written. After the complete limit, the practitioner raises an issue
and operations follow up by hand.

## Raise an issue

"I cannot attend", "Problem with the address" or "Safety concern", with a short note (encrypted). It creates a
`PRACTITIONER_ISSUE` StaffTask with `issueKind` for the ops issues inbox (safety concerns are flagged). It never
changes the booking status. At most 5 open issues per practitioner per visit.

## Visit notes (VISIT_NOTES_ENABLED)

Off by default. When off, the feature is hidden everywhere and every notes call answers 404. When on: a short
plain-text note (encrypted, `VisitNote`) while the visit is in progress or completed and inside the visibility
window; the author sees their own notes; an ADMIN sees all notes behind "Show visit notes" on the ops request
page, each press writing `booking.view_visit_notes`. Representatives cannot read them.
