# API inventory (Part 11)

Every route handler and server action, who may call it, what it accepts, its rate-limit tier and its CORS
policy. Protected pages are listed at the end. Keep this file in step with the code:

- `tests/unit/apiInventory.test.ts` fails if a route handler, an exported method or a server action is
  missing here, or if an action's access differs from `src/server/http/actionAccess.ts`.
- `tests/e2e/apiInventory.spec.ts` walks the tables below against a running build and checks that every
  non-public row refuses a caller without a session, and a caller with the wrong role, with 401, 403 or
  404 (pages without a session may instead redirect to `/login`, see the pages table).

## Rules that apply to every row

- **Order**: authenticate, then authorize, then validate, then act. Default deny.
- **Methods**: only the methods listed. `src/proxy.ts` answers anything else with **405** and an `Allow`
  header before the route runs (`src/server/http/requestRules.ts`). Pages accept GET and HEAD, and POST
  only for server actions. `OPTIONS` is refused everywhere (no CORS preflight is ever answered).
- **Server actions**: `src/proxy.ts` looks the `Next-Action` id up in the build's manifest and checks
  the caller's session against `src/server/http/actionAccess.ts` before Next.js runs the action: no
  session gives **401**, the wrong role or an unknown action gives **404**. The action then checks again
  (`runFormAction`, `requireRoleOr404`, `can`). A browser without JavaScript posts the form without the
  header; the action's own checks still apply.
- **Body size**: 4 KB for `/api/*`, 272 KB for ordinary forms, 6 MB for the upload pages
  (`/admin/practitioners/*`, `/practitioner/profile`). Larger `Content-Length` gets **413** in the proxy;
  route handlers also stop reading at the limit (`src/server/http/body.ts`) and Next.js caps server action
  bodies at 6 MB.
- **Input**: strict Zod schemas on the server (unknown keys rejected). Form fields go through
  `formToObject`, which refuses any field not on the list. Field rules: `docs/INPUT_INVENTORY.md`.
- **Responses**: explicit DTOs only. Errors are generic, carry a request id (`x-request-id`) and never a
  stack trace. Rate limits answer **429** with `Retry-After` from route handlers; server actions show the
  same plain message with the wait time in the form (a server action cannot set an HTTP status).
- **Rate limits**: sliding windows, all numbers in `src/server/security/rateLimitConfig.ts`. Every `/api/*`
  request also counts against tier `api` (100 a minute per IP) in the proxy. Limits are counted before
  anything is looked up, so a refusal never says whether an account or booking exists.
- **Pagination**: no endpoint takes a page size from the client. Lists are capped on the server (50 per
  page for coverage search with at most 1000 pages, 100 to 500 rows on staff screens, 5000 rows for the
  reconciliation export).
- **Ids**: UUIDs and random 256-bit tokens; booking references are random (never sequential).
- **CORS**: same-origin only. No route sends `Access-Control-Allow-*` headers, and `src/proxy.ts` removes
  any that appear. If a route ever needs CORS it must use `src/lib/security/cors.ts` (exact origins from
  `CORS_ALLOWED_ORIGINS`, never `*`, preflight answered by that route).
- **Cron**: `Authorization: Bearer <CRON_SECRET>`, compared in constant time (`src/lib/security/cronAuth.ts`).
  Anything else gets 404.

Access words: **public** (anyone), **grant** (the guest tracking cookie set after reference + mobile
matched), **cron** (CRON_SECRET), **session** (any session, also one waiting for its 2FA step),
**active** (a fully signed-in user of any role), or role names (a fully signed-in user with one of them).

## Route handlers

| Method | Path                                           | Access                    | Input                                                  | Rate limit                      | CORS        |
| ------ | ---------------------------------------------- | ------------------------- | ------------------------------------------------------ | ------------------------------- | ----------- |
| POST   | `/api/coverage-check`                          | public                    | JSON `{ pinCode }` (strict, ≤ 200 bytes) + CSRF header | coverageCheck, api              | same-origin |
| POST   | `/api/cron/retention`                          | cron                      | none                                                   | api                             | same-origin |
| POST   | `/api/cron/credential-expiry`                  | cron                      | none                                                   | api                             | same-origin |
| GET    | `/api/files/photo/[practitionerId]`            | ADMIN, PRACTITIONER (own) | UUID in path                                           | api                             | same-origin |
| GET    | `/api/files/credential/[credentialId]/[index]` | ADMIN, PRACTITIONER (own) | UUID + document index in path                          | api                             | same-origin |
| GET    | `/track/receipt/pdf`                           | grant                     | none (the grant cookie names the booking)              | receipt                         | same-origin |
| GET    | `/account/requests/[id]/receipt/pdf`           | CUSTOMER                  | UUID in path (own booking only)                        | receipt                         | same-origin |
| GET    | `/account/privacy/export`                      | CUSTOMER                  | none (own data only)                                   | dataExport                      | same-origin |
| GET    | `/admin/reconciliation/export`                 | ADMIN                     | query `from`, `to` (YYYY-MM-DD, strict)                | none (ADMIN only, audit-logged) | same-origin |

## Server actions

| Action                          | File                                    | Access                              | Input (fields)                                                                           | Rate limit                                        | CORS        |
| ------------------------------- | --------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------- |
| `bookingStepAction`             | src/app/(public)/book/actions.ts        | public                              | booking form fields (`ALL_FORM_FIELDS`), Turnstile on the last step                      | bookingStep, bookingRequest, bookingRequestMobile | same-origin |
| `sendContactMessageAction`      | src/app/(public)/contact/actions.ts     | public                              | name, mobile, email, message, honeypot, Turnstile                                        | contactMessage                                    | same-origin |
| `guestDataRequestAction`        | src/app/(public)/contact/actions.ts     | public                              | reference, mobile, type, details                                                         | dataRequest, trackLookupReference                 | same-origin |
| `trackLookupAction`             | src/app/(public)/track/actions.ts       | public                              | reference, mobile, Turnstile                                                             | trackLookup, trackLookupReference                 | same-origin |
| `forgetTrackingAction`          | src/app/(public)/track/actions.ts       | public                              | none                                                                                     | none                                              | same-origin |
| `changeWithGrantAction`         | src/app/(public)/track/actions.ts       | public                              | change request fields; needs the grant cookie                                            | changeRequest                                     | same-origin |
| `feedbackWithGrantAction`       | src/app/(public)/track/actions.ts       | public                              | rating, comment; needs the grant cookie                                                  | feedback                                          | same-origin |
| `loginAction`                   | src/app/\_actions/auth.ts               | public                              | email, password, next, Turnstile after 3 failures                                        | login, loginFailure                               | same-origin |
| `signupAction`                  | src/app/\_actions/auth.ts               | public                              | name, email, password, mobile, privacyConsent, Turnstile                                 | signup                                            | same-origin |
| `logoutAction`                  | src/app/\_actions/auth.ts               | public                              | none (ends the caller's own session, if any)                                             | none                                              | same-origin |
| `verifyEmailAction`             | src/app/\_actions/auth.ts               | public                              | token (one-time, hashed at rest)                                                         | none                                              | same-origin |
| `resendVerificationAction`      | src/app/\_actions/auth.ts               | public                              | email                                                                                    | verificationResend, verificationResendIp          | same-origin |
| `forgotPasswordAction`          | src/app/\_actions/auth.ts               | public                              | email                                                                                    | passwordReset, passwordResetIp                    | same-origin |
| `resetPasswordAction`           | src/app/\_actions/auth.ts               | public                              | token, password                                                                          | passwordResetIp                                   | same-origin |
| `acceptInvitationAction`        | src/app/\_actions/auth.ts               | public                              | token, password                                                                          | invitationAccept                                  | same-origin |
| `mfaChallengeAction`            | src/app/\_actions/auth.ts               | session                             | code                                                                                     | mfa                                               | same-origin |
| `confirmEnrolmentAction`        | src/app/\_actions/auth.ts               | session                             | code                                                                                     | mfa                                               | same-origin |
| `logoutAllAction`               | src/app/\_actions/auth.ts               | active                              | none                                                                                     | none                                              | same-origin |
| `changePasswordAction`          | src/app/\_actions/auth.ts               | active                              | currentPassword, password                                                                | passwordChange                                    | same-origin |
| `regenerateRecoveryCodesAction` | src/app/\_actions/auth.ts               | active                              | totpCode                                                                                 | mfa                                               | same-origin |
| `disableMfaAction`              | src/app/\_actions/auth.ts               | active                              | totpCode                                                                                 | mfa                                               | same-origin |
| `googleStartAction`             | src/app/\_actions/auth.ts               | public                              | next (plain internal path); sets the signed Google flow cookie, then redirects to Google | none                                              | same-origin |
| `googleFinishAction`            | src/app/\_actions/auth.ts               | public                              | code, state; needs the Google flow cookie (state match, PKCE)                            | googleSignIn                                      | same-origin |
| `completeGoogleSignupAction`    | src/app/\_actions/auth.ts               | public                              | name, mobile (optional), privacyConsent; needs the Google sign-up cookie                 | signup                                            | same-origin |
| `unlinkGoogleAction`            | src/app/\_actions/auth.ts               | CUSTOMER                            | currentPassword                                                                          | passwordChange                                    | same-origin |
| `addRuleAction`                 | src/app/\_actions/availability.ts       | ADMIN, REPRESENTATIVE, PRACTITIONER | practitionerId, weekday, start, end, validFrom, validUntil                               | none                                              | same-origin |
| `removeRuleAction`              | src/app/\_actions/availability.ts       | ADMIN, REPRESENTATIVE, PRACTITIONER | id                                                                                       | none                                              | same-origin |
| `addExceptionAction`            | src/app/\_actions/availability.ts       | ADMIN, REPRESENTATIVE, PRACTITIONER | practitionerId, date, kind, start, end                                                   | none                                              | same-origin |
| `removeExceptionAction`         | src/app/\_actions/availability.ts       | ADMIN, REPRESENTATIVE, PRACTITIONER | id                                                                                       | none                                              | same-origin |
| `customerChangeAction`          | src/app/account/actions.ts              | CUSTOMER                            | bookingId + change request fields                                                        | changeRequest                                     | same-origin |
| `customerFeedbackAction`        | src/app/account/actions.ts              | CUSTOMER                            | bookingId, rating, comment                                                               | feedback                                          | same-origin |
| `accountDataRequestAction`      | src/app/account/actions.ts              | CUSTOMER                            | type, details                                                                            | dataRequest                                       | same-origin |
| `saveServiceAction`             | src/app/admin/actions.ts                | ADMIN                               | `SERVICE_FIELDS`                                                                         | none                                              | same-origin |
| `setServiceActiveAction`        | src/app/admin/actions.ts                | ADMIN                               | serviceId, active                                                                        | none                                              | same-origin |
| `saveConcernAction`             | src/app/admin/actions.ts                | ADMIN                               | concernId, slug, label, defaultServiceId, isActive, sortOrder                            | none                                              | same-origin |
| `updateSettingsAction`          | src/app/admin/actions.ts                | ADMIN                               | `SETTING_FIELDS` + totpCode                                                              | mfa (fresh 2FA code)                              | same-origin |
| `waiveChargeAction`             | src/app/admin/actions.ts                | ADMIN                               | chargeId, reason, totpCode                                                               | mfa (fresh 2FA code)                              | same-origin |
| `markContactHandledAction`      | src/app/admin/actions.ts                | ADMIN                               | messageId                                                                                | none                                              | same-origin |
| `setDataRequestStatusAction`    | src/app/admin/actions.ts                | ADMIN                               | dataRequestId, status                                                                    | none                                              | same-origin |
| `anonymiseDataRequestAction`    | src/app/admin/actions.ts                | ADMIN                               | dataRequestId, totpCode                                                                  | mfa (fresh 2FA code)                              | same-origin |
| `withdrawContactAction`         | src/app/admin/actions.ts                | ADMIN                               | dataRequestId                                                                            | none                                              | same-origin |
| `addAreaAction`                 | src/app/admin/coverage/actions.ts       | ADMIN                               | pinCode, locality, district                                                              | none                                              | same-origin |
| `setAreaActiveAction`           | src/app/admin/coverage/actions.ts       | ADMIN                               | id, active                                                                               | none                                              | same-origin |
| `previewImportAction`           | src/app/admin/coverage/actions.ts       | ADMIN                               | CSV file (≤ 256 KB)                                                                      | none                                              | same-origin |
| `confirmImportAction`           | src/app/admin/coverage/actions.ts       | ADMIN                               | csv                                                                                      | none                                              | same-origin |
| `createRecordAction`            | src/app/admin/practitioners/actions.ts  | ADMIN                               | userId, displayName                                                                      | none                                              | same-origin |
| `updateProfileAction`           | src/app/admin/practitioners/actions.ts  | ADMIN                               | practitionerId, displayName, bio, displayConsent                                         | none                                              | same-origin |
| `uploadPhotoAction`             | src/app/admin/practitioners/actions.ts  | ADMIN                               | practitionerId + image file (≤ 5 MB)                                                     | none                                              | same-origin |
| `addCredentialAction`           | src/app/admin/practitioners/actions.ts  | ADMIN                               | practitionerId + `CREDENTIAL_FIELDS`                                                     | none                                              | same-origin |
| `updateCredentialAction`        | src/app/admin/practitioners/actions.ts  | ADMIN                               | credentialId + `CREDENTIAL_FIELDS`                                                       | none                                              | same-origin |
| `verifyCredentialAction`        | src/app/admin/practitioners/actions.ts  | ADMIN                               | credentialId                                                                             | none                                              | same-origin |
| `uploadDocumentAction`          | src/app/admin/practitioners/actions.ts  | ADMIN                               | credentialId + PDF/image file (≤ 5 MB)                                                   | none                                              | same-origin |
| `approveServiceAction`          | src/app/admin/practitioners/actions.ts  | ADMIN                               | practitionerId, serviceId, scopeNotes                                                    | none                                              | same-origin |
| `revokeApprovalAction`          | src/app/admin/practitioners/actions.ts  | ADMIN                               | approvalId                                                                               | none                                              | same-origin |
| `addPinsAction`                 | src/app/admin/practitioners/actions.ts  | ADMIN                               | practitionerId, pinCodes                                                                 | none                                              | same-origin |
| `removePinAction`               | src/app/admin/practitioners/actions.ts  | ADMIN                               | practitionerId, pinCode                                                                  | none                                              | same-origin |
| `changeStatusAction`            | src/app/admin/practitioners/actions.ts  | ADMIN                               | practitionerId, status, totpCode                                                         | mfa (fresh 2FA code)                              | same-origin |
| `inviteStaffAction`             | src/app/admin/users/actions.ts          | ADMIN                               | email, name, role, totpCode                                                              | mfa (fresh 2FA code)                              | same-origin |
| `changeRoleAction`              | src/app/admin/users/actions.ts          | ADMIN                               | userId, role, totpCode                                                                   | mfa (fresh 2FA code)                              | same-origin |
| `setActiveAction`               | src/app/admin/users/actions.ts          | ADMIN                               | userId, active, totpCode                                                                 | mfa (fresh 2FA code)                              | same-origin |
| `workflowAction`                | src/app/ops/actions.ts                  | ADMIN, REPRESENTATIVE               | `WORKFLOW_FIELDS`                                                                        | none                                              | same-origin |
| `revealContactAction`           | src/app/ops/actions.ts                  | ADMIN, REPRESENTATIVE               | bookingId, field (audit-logged)                                                          | none                                              | same-origin |
| `handleChangeRequestAction`     | src/app/ops/actions.ts                  | ADMIN, REPRESENTATIVE               | changeRequestId, decision, newDate, newTimeSlot, note                                    | none                                              | same-origin |
| `logMessageSentAction`          | src/app/ops/actions.ts                  | ADMIN, REPRESENTATIVE               | bookingId, template, channel                                                             | none                                              | same-origin |
| `createStaffTaskAction`         | src/app/ops/actions.ts                  | ADMIN, REPRESENTATIVE               | type, bookingReference, note                                                             | none                                              | same-origin |
| `markStaffTaskDoneAction`       | src/app/ops/actions.ts                  | ADMIN, REPRESENTATIVE               | taskId                                                                                   | none                                              | same-origin |
| `revealVisitNotesAction`        | src/app/ops/actions.ts                  | ADMIN                               | bookingId (audit-logged)                                                                 | none                                              | same-origin |
| `startVisitAction`              | src/app/practitioner/actions.ts         | PRACTITIONER                        | bookingId, suitabilityConfirmed (assigned visits only)                                   | none                                              | same-origin |
| `completeVisitAction`           | src/app/practitioner/actions.ts         | PRACTITIONER                        | `COMPLETE_FIELDS` (assigned visits only)                                                 | none                                              | same-origin |
| `raiseIssueAction`              | src/app/practitioner/actions.ts         | PRACTITIONER                        | bookingId, kind, note                                                                    | none                                              | same-origin |
| `addVisitNoteAction`            | src/app/practitioner/actions.ts         | PRACTITIONER                        | bookingId, note (only when VISIT_NOTES_ENABLED)                                          | none                                              | same-origin |
| `updateOwnProfileAction`        | src/app/practitioner/profile/actions.ts | PRACTITIONER                        | bio, displayConsent                                                                      | none                                              | same-origin |
| `uploadOwnPhotoAction`          | src/app/practitioner/profile/actions.ts | PRACTITIONER                        | image file (≤ 5 MB)                                                                      | none                                              | same-origin |

Staff actions have no rate limit of their own: they need a signed-in staff account with 2FA, short
idle timeouts (docs/AUTH.md), and the sensitive ones ask for a fresh 2FA code.

## Protected pages

Pages read data only (GET never changes state). Without a session, the hidden staff areas answer 404 so
their existence is not revealed; other areas redirect a page load to `/login` (303) and answer anything
else (downloads such as the receipt PDF, scripts) with 401. A signed-in user with the wrong role always
gets 404.

| Path                             | Access                | Without a session |
| -------------------------------- | --------------------- | ----------------- |
| `/admin`                         | ADMIN                 | 404               |
| `/admin/audit`                   | ADMIN                 | 404               |
| `/admin/charges`                 | ADMIN                 | 404               |
| `/admin/concerns`                | ADMIN                 | 404               |
| `/admin/coverage`                | ADMIN                 | 404               |
| `/admin/data-requests`           | ADMIN                 | 404               |
| `/admin/feedback`                | ADMIN                 | 404               |
| `/admin/messages`                | ADMIN                 | 404               |
| `/admin/messages/[id]`           | ADMIN                 | 404               |
| `/admin/practitioners`           | ADMIN                 | 404               |
| `/admin/practitioners/[id]`      | ADMIN                 | 404               |
| `/admin/reconciliation`          | ADMIN                 | 404               |
| `/admin/services`                | ADMIN                 | 404               |
| `/admin/settings`                | ADMIN                 | 404               |
| `/admin/users`                   | ADMIN                 | 404               |
| `/ops`                           | ADMIN, REPRESENTATIVE | 404               |
| `/ops/changes`                   | ADMIN, REPRESENTATIVE | 404               |
| `/ops/issues`                    | ADMIN, REPRESENTATIVE | 404               |
| `/ops/practitioners`             | ADMIN, REPRESENTATIVE | 404               |
| `/ops/practitioners/[id]`        | ADMIN, REPRESENTATIVE | 404               |
| `/ops/requests/[id]`             | ADMIN, REPRESENTATIVE | 404               |
| `/practitioner`                  | PRACTITIONER          | redirect          |
| `/practitioner/availability`     | PRACTITIONER          | redirect          |
| `/practitioner/profile`          | PRACTITIONER          | redirect          |
| `/practitioner/visits/[id]`      | PRACTITIONER          | redirect          |
| `/account`                       | CUSTOMER              | redirect          |
| `/account/privacy`               | CUSTOMER              | redirect          |
| `/account/requests/[id]`         | CUSTOMER              | redirect          |
| `/account/requests/[id]/receipt` | CUSTOMER              | redirect          |
| `/security`                      | active                | redirect          |
| `/login/continue`                | active                | redirect          |

Everything else under `src/app` is a public page (home, services, booking, tracking, contact, legal
pages, sign-in, sign-up, password reset, email verification, invitation acceptance).
