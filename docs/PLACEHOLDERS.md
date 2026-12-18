# SOMATRIX: placeholders

Every piece of placeholder or unconfirmed content goes here so the founders can replace it with
real, consented content before launch. Do not invent data (see CLAUDE.md).

## Content placeholders

| Where                                                                                                    | What is needed                                                          | Marked as                               | Status   |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------- | -------- |
| `prisma/seed.ts` service descriptions (Physiotherapy home visit, Chiropractic care, Dry cupping therapy) | Clinically reviewed descriptions                                        | NEEDS CLINICAL REVIEW                   | Open     |
| `src/server/policies.ts` `PRIVACY_NOTICE_VERSION`, `CHARGE_RULES_VERSION`                                | Final versions once the legal text exists                               | NEEDS LEGAL REVIEW                      | Open     |
| Settings `cancellationChargePaise`, `rescheduleChargePaise`, `chargeFromStatus`                          | Founders confirm the charge rules                                       | NEEDS CONFIRMATION                      | Open     |
| Settings `travelBufferMinutes` (30), `defaultVisitMinutes` (60)                                          | Founders tune the starting values                                       | NEEDS CONFIRMATION                      | Open     |
| `/privacy` Privacy notice (Part 4; `/signup` links here)                                                 | Reviewed privacy notice text                                            | NEEDS LEGAL REVIEW                      | Open     |
| `/privacy`: legal entity name and address, retention periods, records kept by law, grievance officer     | Real details                                                            | NEEDS LEGAL REVIEW                      | Open     |
| `/terms` Terms of service, incl. liability, governing law and disputes                                   | Reviewed terms                                                          | NEEDS LEGAL REVIEW                      | Open     |
| `/cancellation-policy` and the charge rules shown on `/`, `/how-it-works`, `/faq`                        | Reviewed policy; founders confirm the rules                             | NEEDS LEGAL REVIEW / NEEDS CONFIRMATION | Open     |
| `/practitioner-verification` policy text                                                                 | Reviewed policy                                                         | NEEDS LEGAL REVIEW                      | Open     |
| `/how-it-works` "Before the visit" preparation advice                                                    | Clinically reviewed advice                                              | NEEDS CLINICAL REVIEW                   | Open     |
| `/about` founders' note                                                                                  | A short note from Bhavesh Kumar and Parvez Musharaff in their own words | NEEDS CONFIRMATION                      | Open     |
| `/book` interim page ("request form not open yet")                                                       | Replaced by the request form in Part 6                                  | Interim                                 | Done     |
| `UrgentHelp` box on `/book` and `/book/received`: examples of urgent situations                          | Clinically reviewed examples                                            | NEEDS CLINICAL REVIEW                   | Open     |
| Setting `urgentKeywords` (chest pain, cannot breathe, unconscious, severe bleeding, head injury)         | Clinically reviewed keyword list for the possibleUrgent staff flag      | NEEDS CLINICAL REVIEW                   | Open     |
| `/book` fees and charges box, `/track` charge notes                                                      | Founders confirm the charge rules                                       | NEEDS CONFIRMATION                      | Open     |
| `src/server/receipts/businessDetails.ts`: legal entity name, registered address (receipts)               | Real details                                                            | NEEDS CONFIRMATION                      | Open     |
| Receipts: GST details and invoice rules                                                                  | Confirm with an accountant whether receipts must be tax invoices        | NEEDS CONFIRMATION                      | Open     |
| Setting `retentionDaysSensitive` (unset) and what a deletion keeps                                       | Retention period and records to keep, from legal advice                 | NEEDS LEGAL REVIEW                      | Open     |
| `prisma/seed.ts` "Sample Practitioner 1/2"                                                               | Development only (APP_ENV=development). Never in staging or production  | Named "Sample Practitioner"             | Dev only |
| `public/.well-known/security.txt` Contact (Part 12)                                                      | A real security contact mailbox; renew `Expires` every year             | NEEDS CONFIRMATION                      | Open     |

## Photo slots

Defined in `src/components/ui/photoSlots.ts` and shown with `<PhotoSlot name="..." />`. Until a slot has a
real photo it shows a framed placeholder saying "Photo to be added". To add a photo: put the file under
`public/photos/`, set the slot's `src`, and keep the written consent of everyone shown. Never use stock faces or
AI-generated people.

| Slot name             | Page         | Photo needed                                                                                       | Alt text                                                                      | Status |
| --------------------- | ------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------ |
| `home-visit`          | Home         | A real home visit in progress: practitioner and client (consent from both), an ordinary Delhi home | A SOMATRIX physiotherapist working with a client in the client's living room  | Open   |
| `practitioner-checks` | Home         | A practitioner at a front door showing their SOMATRIX identity card (practitioner's consent)       | A SOMATRIX practitioner at a client's front door, showing their identity card | Open   |
| `how-it-works-call`   | How it works | A team member on a call with a customer (team member's consent; no customer visible)               | A member of the SOMATRIX team on a phone call at a desk                       | Open   |
| `founders`            | About        | A natural photo of the two founders together (their consent)                                       | Bhavesh Kumar and Parvez Musharaff, founders of SOMATRIX                      | Open   |

## Configuration values to be provided

| Variable                      | What is needed                                                                                                                                                    | Status             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `NEXT_PUBLIC_SUPPORT_PHONE`   | Real SOMATRIX support phone number                                                                                                                                | NEEDS CONFIRMATION |
| `NEXT_PUBLIC_SUPPORT_EMAIL`   | Real SOMATRIX support email address                                                                                                                               | NEEDS CONFIRMATION |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | SOMATRIX WhatsApp Business number (the WhatsApp button is hidden until set). Founders gave +91 92896 14869 on 2026-12-18; set it in each deployment's environment | Confirmed          |

The WhatsApp button's pre-filled message is set in `src/lib/whatsapp.ts`
(`WHATSAPP_GREETING`): "Hello SOMATRIX, I have a question about a home visit."
NEEDS CONFIRMATION by the founders.
