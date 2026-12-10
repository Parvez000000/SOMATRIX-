# SOMATRIX: placeholders

Every piece of placeholder or unconfirmed content goes here so the founders can replace it with
real, consented content before launch. Do not invent data (see CLAUDE.md).

## Content placeholders

| Where                                                                                                    | What is needed                                                         | Marked as                   | Status   |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------- | -------- |
| `prisma/seed.ts` service descriptions (Physiotherapy home visit, Chiropractic care, Dry cupping therapy) | Clinically reviewed descriptions                                       | NEEDS CLINICAL REVIEW       | Open     |
| `src/server/policies.ts` `PRIVACY_NOTICE_VERSION`, `CHARGE_RULES_VERSION`                                | Final versions once the legal text exists                              | NEEDS LEGAL REVIEW          | Open     |
| Settings `cancellationChargePaise`, `rescheduleChargePaise`, `chargeFromStatus`                          | Founders confirm the charge rules                                      | NEEDS CONFIRMATION          | Open     |
| Settings `travelBufferMinutes` (30), `defaultVisitMinutes` (60)                                          | Founders tune the starting values                                      | NEEDS CONFIRMATION          | Open     |
| `/signup` link to `/privacy` (page not built yet)                                                        | Privacy notice text                                                    | NEEDS LEGAL REVIEW          | Open     |
| `prisma/seed.ts` "Sample Practitioner 1/2"                                                               | Development only (APP_ENV=development). Never in staging or production | Named "Sample Practitioner" | Dev only |

## Photo slots

| Slot name | Page | Alt text | Status |
| --------- | ---- | -------- | ------ |

## Configuration values to be provided

| Variable                    | What is needed                      | Status             |
| --------------------------- | ----------------------------------- | ------------------ |
| `NEXT_PUBLIC_SUPPORT_PHONE` | Real SOMATRIX support phone number  | NEEDS CONFIRMATION |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Real SOMATRIX support email address | NEEDS CONFIRMATION |
