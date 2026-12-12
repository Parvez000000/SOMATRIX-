# Operations and admin panel (Part 7)

`/ops` is for REPRESENTATIVE and ADMIN. `/admin` is for ADMIN only. Every page, server action and route handler
checks the role on the server (`requireRoleOr404`), and the repository checks the policy again with `can()`
(`src/server/authz/can.ts`). A REPRESENTATIVE gets a 404 for every `/admin` path, from the proxy gate and from
each page. `tests/unit/staffAreas.test.ts` checks every page and action file; `tests/db/operations.test.ts`
calls the repositories directly as a forged request would.

All `/ops` and `/admin` responses carry `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`
(`src/proxy.ts`), plus noindex metadata. Queue and audit filters in the query string hold only a status, a
service id, a pin code, a locality, a role, an action code, an id or a date. No name, mobile number or address is
ever put in a URL.

## Request queue and one request

- `/ops`: open requests oldest first, with filters for status, service, pin code or locality, and the flags
  (possible duplicate, possible urgent, service not offered).
- `/ops/requests/[id]`: details, history, next steps and message helper. Opening it writes
  `booking.view_details`. The address and the mobile number are not in the page: "Show address" and
  "Show mobile number" are POST actions that write `booking.view_address` / `booking.view_mobile` every time.
  The mobile number is a `tel:` link.

## Status workflow

The single transition table is `src/server/bookings/transitions.ts` (with `guardFailures` and
`availableActions`). `src/server/repositories/bookingOps.ts` runs every step in one transaction that locks the
booking row, checks the table and guards, and writes a BookingEvent. Optional short notes are encrypted
(`BookingEvent.noteEnc`, added in migration `20261212070000_operations_panel`).

| Step                                                                          | From                                                   | To                            |
| ----------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------- |
| Claim                                                                         | Request received                                       | Awaiting customer call        |
| Mark availability checked (service set, pin covered)                          | Awaiting customer call                                 | Availability checked          |
| Assign (consent recorded, eligible, window valid)                             | Availability checked                                   | Practitioner assigned         |
| Reassign or change window                                                     | Practitioner assigned, Confirmed                       | Practitioner assigned         |
| Confirm (practitioner, consent, fee, window, acceptance of this practitioner) | Practitioner assigned                                  | Confirmed                     |
| Reschedule                                                                    | Availability checked, Practitioner assigned, Confirmed | Rescheduled                   |
| Propose new time                                                              | Rescheduled                                            | Availability checked          |
| Cancel (reason code)                                                          | any non-final status                                   | Cancelled                     |
| Start / complete visit (Part 8, see docs/PRACTITIONER_PORTAL.md)              | Confirmed / Visit in progress                          | Visit in progress / Completed |

Steps without a status change: log a communication (encrypted CommunicationLog), set the service (from the
publicly listed services), record sharing consent (ConsentRecord, source CALL), set the quoted fee (integer
paise; outside the service's fee guidance is allowed and writes `booking.fee_outside_guidance`), record customer
acceptance.

- Changing the fee, the service, the practitioner or the window clears the customer's acceptance.
- Assigning re-runs every eligibility rule inside the transaction, after an advisory lock on the practitioner, so
  a forged request or a race cannot assign an ineligible or double-booked practitioner. Confirming re-checks
  eligibility too.
- Arrival window: India time, in the future, one day, 30 minutes to 4 hours, at most 60 days ahead.
- If the practitioner's availability says unavailable or not set, staff must tick "agreed by phone"; that writes
  `booking.assign_availability_override` (decision of 2026-12-12).
- A staff reschedule clears the practitioner, window and acceptance; with a new date it goes straight on to
  Availability checked. Staff cancellations and reschedules never create a charge.

## Change requests and charges

`/ops/changes` lists customers' open ChangeRequests (`src/server/repositories/changeRequests.ts`). Applying one
uses the transition table. A PENDING CustomerCharge is created only by `chargeForChangeRequest`: initiated by the
customer, and `statusAtRequest` at or after the setting `chargeFromStatus`. The amount is read from settings when
the request is applied. A rejected request creates nothing. `/admin/charges`: only an ADMIN can waive, with a
reason and a fresh 2FA code (`charge.waive` audit entry).

## Message helper

`src/server/bookings/messages.ts` builds six templates from facts that have no field for an address or health
text. Staff copy and send by hand; "Log as sent" saves a CommunicationLog entry naming the template.

## Admin

Services, concerns, coverage, practitioners, staff (invite, role change and deactivation all need a fresh 2FA
code), settings (fresh 2FA, each changed key audit-logged), pending charges, completed visits with a CSV export
(`GET /admin/reconciliation/export`, audit-logged, formula cells get a leading apostrophe), audit log with
filters, contact messages (opening one is audit-logged) and data requests (viewing the list is audit-logged).
