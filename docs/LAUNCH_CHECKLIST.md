# SOMATRIX launch checklist (Part 14)

The manual work left before real customers use the site. The code side is in `docs/SECURITY_AUDIT.md` (no open
critical or high findings) and `docs/DEPLOYMENT.md`. Nothing here can be done by the code alone: each item
needs a person, a decision or access to the real hosting.

Owners: **Founders** (Bhavesh Kumar and Parvez Musharaff), **Legal** (a lawyer qualified in the relevant state
law and data protection), **Clinical** (a qualified physiotherapist reviewer), **Accountant**, **Ops lead** (the
person running day-to-day operations), **Tech** (whoever deploys and runs the site). Replace these with names.
Tick each item and write the date and who did it.

Nothing in this file is legal advice. Where it names a law or a date, that is a pointer for the reviewer to
check, not a conclusion.

## 1. Legal and regulatory review (home healthcare)

Delhi NCR covers areas in more than one state and union territory (for example the NCT of Delhi, and districts
of Haryana and Uttar Pradesh). Each item below must be checked for **every state or territory where a pin code
on the coverage list sits**, not only Delhi.

| Done | Item                                                                                                                                                                                                                                                                                                                           | Owner           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| [ ]  | List the states/territories the coverage pin codes fall in, and keep that list next to the coverage import.                                                                                                                                                                                                                    | Founders        |
| [ ]  | Practitioner credentials and registration: what registration each service needs in each state (for example physiotherapists under the allied and healthcare professions framework), and which council or register to check. Update the "required credential" types in the admin panel to match.                                | Legal           |
| [ ]  | Professional scope: what a physiotherapist, a chiropractor and a dry cupping practitioner may lawfully do in a home visit in each state. Review it against the NCAHP notice quoted in the SRS (attach the notice to this checklist; it is not in the repository). Chiropractic and dry cupping stay hidden until this is done. | Legal, Clinical |
| [ ]  | Business permissions: entity registration, any health-establishment or clinical-establishment registration that applies to a home-visit booking service in each state, shops and establishments, professional tax.                                                                                                             | Legal           |
| [ ]  | Insurance: professional indemnity for practitioners (who holds it, minimum cover), general liability for SOMATRIX, and what the practitioner agreement says about it.                                                                                                                                                          | Founders, Legal |
| [ ]  | Biomedical or other waste handling where relevant (for example single-use items from dry cupping): who disposes of it and how, under the applicable waste rules.                                                                                                                                                               | Legal, Clinical |
| [ ]  | Wet cupping (hijama) stays out of the MVP. Confirm in writing that it is not offered, and keep the code block (it cannot be switched off).                                                                                                                                                                                     | Founders        |
| [ ]  | Practitioner agreement: scope, conduct, identity card, data handling (what they may see and when), payment collection, no-show rules.                                                                                                                                                                                          | Legal, Founders |

## 2. Policies, privacy and consumer law

| Done | Item                                                                                                                                                                                                                                                                                                                                                                                                                               | Owner           |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| [ ]  | Review the Privacy Notice (`/privacy`), Terms (`/terms`) and Cancellation and Rescheduling policy (`/cancellation-policy`) against the Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025 (notified on 13 November 2025; the published timeline puts most obligations in force from 13 May 2027, but build to them now). Then bump `PRIVACY_NOTICE_VERSION` / `CHARGE_RULES_VERSION` in `src/server/policies.ts`. | Legal           |
| [ ]  | Under the DPDP framework: notice contents, consent wording for each consent the site records (contact, privacy notice, charge rules, practitioner sharing, guardian declaration), grievance officer details, how data-principal requests are answered and how fast, breach notification steps, children's data (requests for under-18s).                                                                                           | Legal           |
| [ ]  | Decide how deletion requests reach guest bookings that share the requester's mobile number but were never linked to their account (audit finding F-06). Until decided, the admin checks them by hand.                                                                                                                                                                                                                              | Legal, Founders |
| [ ]  | Set the retention period (`retentionDaysSensitive` setting) and what a deletion must keep by law (payments, receipts). Schedule the retention job.                                                                                                                                                                                                                                                                                 | Legal, Tech     |
| [ ]  | Consumer-law disclosure of the cancellation and rescheduling charges: shown before the request (it is, on `/book`) and again in the confirmed details; wording reviewed; no hidden charges.                                                                                                                                                                                                                                        | Legal           |
| [ ]  | GST and invoice rules: whether SOMATRIX must issue tax invoices or bills of supply, on what (the service fee, the charges, a commission), and what the receipt must show. Replace the placeholders in `src/server/receipts/businessDetails.ts`.                                                                                                                                                                                    | Accountant      |

## 3. Money decisions to write down

The code stores and shows these rules; the founders must decide them and write them in the policy pages
(they are marked NEEDS CONFIRMATION today).

| Done | Decision                                                                                                                                                                 | Owner                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| [ ]  | When charges apply (today: customer cancels or reschedules after CONFIRMED; Rs. 100 / Rs. 50; never when SOMATRIX cancels).                                              | Founders             |
| [ ]  | How charges are collected (today: recorded as PENDING, collected by hand; there is no online payment).                                                                   | Founders             |
| [ ]  | How SOMATRIX is paid when practitioners collect the money (commission, invoice from the practitioner, settlement cycle); reconcile with the admin reconciliation export. | Founders, Accountant |
| [ ]  | Whether fees and charges include GST.                                                                                                                                    | Accountant           |
| [ ]  | No-show handling: customer not at home, practitioner does not arrive (who pays, what the customer is told, how it is recorded).                                          | Founders             |

## 4. Content and real data

| Done | Item                                                                                                                                                                                                                                     | Owner                     |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| [ ]  | Import the real pin code list (Admin, Coverage, CSV import with preview). Only pin codes you can actually serve.                                                                                                                         | Ops lead                  |
| [ ]  | Clinical review of the urgent-wording keyword list (`urgentKeywords` setting). The site no longer shows a "not an emergency, call 112" notice (founder choice 2026-12-19); confirm that is acceptable.                                   | Clinical                  |
| [ ]  | Replace every placeholder in `docs/PLACEHOLDERS.md` with real text (service descriptions, preparation advice, founders' note, policies).                                                                                                 | Founders, Clinical, Legal |
| [ ]  | Real photographs for every photo slot, each with written consent from everyone shown (no stock or AI faces).                                                                                                                             | Founders                  |
| [ ]  | Real support phone and email (`NEXT_PUBLIC_SUPPORT_PHONE`, `NEXT_PUBLIC_SUPPORT_EMAIL`), the WhatsApp number (`NEXT_PUBLIC_WHATSAPP_NUMBER`, given as +91 92896 14869) and a real security contact in `public/.well-known/security.txt`. | Founders, Tech            |
| [ ]  | Run `npm run check:launch-content -- --report` with production settings (`APP_ENV=production`, `ALLOW_PLACEHOLDER_CONTENT=false`) and fix everything it lists; the production build fails until it is empty.                             | Tech                      |

## 5. Accounts, keys and hosting

| Done | Item                                                                                                                                                                                                                                                               | Owner              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| [ ]  | Create the first ADMIN with `npm run create-admin` (PowerShell on Windows), then invite the second ADMIN and the REPRESENTATIVES. Every ADMIN and REPRESENTATIVE enrols 2FA (the app forces it) and stores their recovery codes safely.                            | Founders           |
| [ ]  | Decide whether practitioners must also use 2FA (audit finding F-10; recommended, since they see addresses).                                                                                                                                                        | Founders           |
| [ ]  | Verify and approve real practitioners: identity, registration, required credentials in date, service approvals, pin codes, display consent.                                                                                                                        | Founders, Ops lead |
| [ ]  | Remove all sample and test data. Production must have no "Sample Practitioner" rows and no test bookings.                                                                                                                                                          | Tech               |
| [ ]  | Rotate every development key: new `SESSION_SECRET`, `FIELD_ENCRYPTION_KEY`, `PASSWORD_PEPPER`, `CRON_SECRET`, database passwords, storage keys, email key, Turnstile keys, Redis token. Set `SECRET_FINGERPRINTS_OTHER_ENVS` so the build refuses a shared secret. | Tech               |
| [ ]  | Set all production environment variables (`docs/DEPLOYMENT.md` section 2), including `TRUSTED_IP_HEADER` for the host, `sslmode=verify-full` on the database URL, and `APP_ENV=production`. The build log must show `check:env passed`.                            | Tech               |
| [ ]  | Domain, DNS and HTTPS (HSTS is sent; decide on HSTS preload only after a few weeks of stable HTTPS).                                                                                                                                                               | Tech               |
| [ ]  | Email domain verification for the sending domain: SPF, DKIM (and DMARC), tested with a real invitation and password reset.                                                                                                                                         | Tech               |
| [ ]  | Managed Postgres in an India region; Redis (Upstash) with TLS; private storage bucket with no public access.                                                                                                                                                       | Tech               |
| [ ]  | Schedule the daily jobs: `POST /api/cron/credential-expiry` and `POST /api/cron/retention` with the `CRON_SECRET` bearer.                                                                                                                                          | Tech               |

## 6. Backups, monitoring and incidents

| Done | Item                                                                                                                                                            | Owner    |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| [ ]  | Automatic database backups enabled, kept encrypted, and a **restore test completed** into a separate database (`docs/DEPLOYMENT.md` section 5). Write the date. | Tech     |
| [ ]  | Error monitoring (scrubbed of personal data) and uptime monitoring on, with alerts to a phone.                                                                  | Tech     |
| [ ]  | An incident contact written down (who is called for a data breach, an outage, a safety complaint), and the breach-notification steps from the legal review.     | Founders |

## 7. Staging run and scans

| Done | Item                                                                                                                                                                                                                                                                                                                                                          | Owner          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| [ ]  | Staging run of the whole journey with real provider keys: guest request, account request, the call, assignment, customer acceptance, confirmation, visit start, completion with payment record, receipt, feedback, a customer cancellation and a rescheduling after CONFIRMED (charges appear as PENDING), an ADMIN waiver, a staff cancellation (no charge). | Ops lead, Tech |
| [ ]  | A privacy request of each type from staging (export, correction, deletion, stop contacting me) reaches the admin inbox and is carried out.                                                                                                                                                                                                                    | Ops lead       |
| [ ]  | OWASP ZAP baseline scan against staging; fix or record every warning in `docs/SECURITY_AUDIT.md`.                                                                                                                                                                                                                                                             | Tech           |
| [ ]  | `npm run check:exposed -- https://<host>` and `npm run check:headers -- https://<host>` against the live site.                                                                                                                                                                                                                                                | Tech           |
| [ ]  | Re-check the live site headers with securityheaders.com and the Mozilla Observatory; record the grades.                                                                                                                                                                                                                                                       | Tech           |
| [ ]  | Check the pre-commit secret scan on a Windows machine after the Part 14 fix (commit a harmless file; the hook should pass).                                                                                                                                                                                                                                   | Founders       |
| [ ]  | When all of the above is done, mark check 19 ("Full audit") PASS in `docs/SECURITY_AUDIT.md`.                                                                                                                                                                                                                                                                 | Tech           |
