# After the visit and privacy rights (Part 9)

## Who can do what

| What                                | Signed-in customer                              | Guest                                                      | Staff                                              |
| ----------------------------------- | ----------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------- |
| Receipt page and PDF                | Own bookings (verified email)                   | With the tracking grant (reference AND mobile, 30 minutes) | Not through these routes                           |
| Feedback (1 to 5, optional comment) | Own Completed bookings, once                    | With the tracking grant, once                              | ADMIN reads at `/admin/feedback`                   |
| Follow-up request                   | Prefill incl. address (decrypted on the server) | Prefill without address (chosen by Gursimar, 2026-12-12)   | No                                                 |
| Privacy requests                    | `/account/privacy`                              | Contact page, reference AND mobile                         | ADMIN works through them at `/admin/data-requests` |
| Data export (JSON)                  | `/account/privacy/export`, own account only     | Through a request to ADMIN                                 | No                                                 |

A booking that is not the customer's always looks like one that does not exist (null / 404 / the
same "could not find" message).

## Receipts

- Available only when the booking is `COMPLETED`, `visitOutcome = SERVICE_PROVIDED` and a payment
  was recorded (amount > 0, method, time). See `src/server/receipts/receiptRules.ts`.
- Pages: `/account/requests/<id>/receipt`, `/track/receipt`. PDFs: the same path plus `/pdf`
  (GET route handlers that read only). The PDF is generated on each request by the in-house writer
  `src/lib/pdf/textPdf.ts` (standard Helvetica, no embedded fonts, no dependency). There is never a
  stored file or public URL. `Cache-Control: no-store` on the PDFs, and the proxy adds it to `/track`
  and `/book` (`/account` already had it).
- Shows: reference, visit date, service (delivered, else final, else requested), practitioner
  display name, verified credentials marked `showToCustomers` (registration numbers only), amount,
  method, SOMATRIX details from `src/server/receipts/businessDetails.ts` (placeholders, NEEDS
  CONFIRMATION) and a GST placeholder. TODO: confirm GST and invoice rules with an accountant.

## Feedback

- `Feedback.commentEnc` (AES-256-GCM, context `Feedback.comment`): comments may mention health.
- Once per booking: checked first, and the unique index on `Feedback.bookingId` holds under races.
- Never published in v1.

## Follow-up requests

- "Request a follow-up visit" links to `/book?followUp=<bookingId>`. The page fills in the service
  (if still listed), else the concern, plus locality and pin code; the address only for the owner.
- On submit the booking service checks the link again (owner, or a grant for that same booking,
  and the booking is Completed). Anything else is ignored: the request is still sent, unlinked.
- A follow-up that picks a service also records the earlier visit's concern (if still active).

## Privacy requests

- Types: `EXPORT`, `CORRECTION` (details required), `DELETE`, `WITHDRAW_CONTACT` (new enum value).
  Details are encrypted. One open request of each type per requester. Each creates a
  `DATA_REQUEST` staff task.
- ADMIN actions: Start, Mark completed (EXPORT and CORRECTION only), Reject, "Stop contacting them"
  (sets `withdrawnAt` on the CONTACT consents of the account and its bookings, or the guest's
  booking), and "Anonymise now" for DELETE (fresh 2FA code).

## Anonymising (deletion requests)

Open bookings must be finished or cancelled first. Then, in one transaction:

- Bookings (all of the account's, or the guest's one): address, landmark, access instructions,
  concern text, existing condition, accessibility needs and the outcome note are erased
  (`sensitiveErasedAt`); contact name and patient name become "Removed"; the mobile number is
  removed (`anonymisedAt`).
- Communication notes, staff task notes, feedback comments and visit notes are removed. Encrypted
  notes in the append-only `BookingEvent` history are cleared through the owner function
  `somatrix_erase_booking_event_notes` (the trigger allows clearing `noteEnc` and nothing else; the
  app role still has no UPDATE on the table).
- The account: email `deleted-<id>@deleted.invalid`, name "Removed", no mobile, no password,
  SUSPENDED, sessions and tokens deleted. Data request details are cleared.
- Kept (NEEDS LEGAL REVIEW): reference, dates, status, service, fee, payment, charges, consent
  records, status history and the audit log.
- Part 14: contact form messages sent from the account's email or mobile number, or from the mobile number
  of the bookings being erased, are deleted in the same step.
- Not covered automatically: guest bookings made with the same mobile number but not linked to the account
  (audit finding F-06, needs a legal decision on identity checks). The admin handles those by hand.

## Retention job

- Setting `retentionDaysSensitive` (30 to 3650 days), unset by default, NEEDS LEGAL REVIEW. Editable
  on `/admin/settings`; leaving it empty removes the row.
- `POST /api/cron/retention` with `Authorization: Bearer <CRON_SECRET>`. While unset it returns
  `{ enabled: false, erased: 0 }` and changes nothing. When set, it erases the encrypted sensitive
  fields (same list as above, not names or the mobile number) of bookings completed or cancelled more
  than that many days ago, in batches, and writes one SYSTEM audit entry.
- Part 12: schedule it daily.

## Charges shown to customers

Pending charges appear on tracking and the account request page with their reason: what the customer
asked for, when, and the status the booking had then. The account list shows the amount too.
