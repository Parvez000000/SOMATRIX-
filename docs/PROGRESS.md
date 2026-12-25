# SOMATRIX: progress

Tick a part when it is done (lint, typecheck and tests pass). See CLAUDE.md for the working agreement.

- [x] Part 1: Scaffold and secrets baseline
- [x] Part 2: Database
- [x] Part 3: Auth and access control
- [x] Part 4: Design system and public site
- [x] Part 5: Services, coverage areas, practitioner records
- [x] Part 6: Booking request and tracking
- [x] Part 7: Operations panel
- [x] Part 8: Practitioner portal and visit completion
- [x] Part 9: Receipts, feedback, follow-up, privacy rights
- [x] Part 10: Input safety
- [x] Part 11: API hardening
- [x] Part 12: Config and deployment hardening
- [x] Part 13: Dependencies
- [x] Part 14: Security audit
- [x] Extra: Sign in with Google for customers (docs/AUTH.md, setup in docs/GOOGLE_SIGN_IN.md)
- [x] Extra: staff area layout: grouped sidebar navigation (menu button on phones), admin overview page
- [x] Extra: Branded sign-in, sign-up and password pages (src/components/auth/AuthShell.tsx)
- [x] Extra: Show / Hide button on every password box (src/components/ui/PasswordInput.tsx)
- [x] Extra: Dockerfile and Koyeb staging guide (docs/KOYEB.md)

## Assumptions

- Koyeb (2026-12-25): the guide covers staging only. Koyeb has no India region (NEEDS CONFIRMATION: founders and legal
  review before real customer data). TODO: a scheduler for the two daily jobs.
- Sign in with Google (approved by Gursimar 2026-12-13): customers only; staff stay on email, password and 2FA. A
  first Google sign-in links to an existing customer with the same email; if that account never confirmed its email,
  its password is removed. Google sign-in does not count towards, or check, the password lockout (Google has already
  checked the person). Keys optional in every APP_ENV; the button is hidden without them.

- Booking reference display format: the brief's paste showed a garbled separator; assumed a hyphen (SOM-XXXXX-XXXXX). NEEDS CONFIRMATION.
- Part 1: provider keys (`EMAIL_*`, `STORAGE_*`, TURNSTILE_SECRET_KEY, CRON_SECRET, RATE_LIMIT_REDIS_URL) and the public support/Turnstile values are optional only when APP_ENV=development. They are required in staging as well as production, so staging mirrors production. Confirmed by Gursimar on 2026-12-10.
- Part 1: CRON_SECRET and PASSWORD_PEPPER must be at least 32 bytes, like SESSION_SECRET.
- Part 1: when APP_ENV=production, NODE_ENV must also be production and APP_URL must use https.
- Part 1: env is validated at server start through src/instrumentation.ts, which prints the problem list (names only, never values) and exits with code 1.
- Part 1: in the browser, publicEnv treats support phone/email and Turnstile site key as optional (the strict production check runs on the server at start-up). NEXT_PUBLIC_SITE_NAME defaults to SOMATRIX.
- Part 1: the home page is a minimal placeholder; real design, fonts and palette come in Part 4.
- Part 1: Next.js 16.5.1 with its defaults kept (Turbopack, cacheComponents, partialPrefetching). AGENTS.md is Next.js's own file and is re-added by `next dev`.
- Part 2: schema approved by Gursimar on 2026-12-10 (draft posted in the project thread), with these defaults:
  preferred time is a slot (Morning 08-12, Afternoon 12-16, Evening 16-20 IST); weekly availability is stored as
  Asia/Kolkata wall-clock minutes; the practitioner visibility window ends 12 h after the later of arrival window
  end and completion, and stays open while VISIT_IN_PROGRESS.
- Part 2: practitioners see visit details only when the booking is CONFIRMED, VISIT_IN_PROGRESS or COMPLETED (and
  inside the window). Before confirmation they see only service, date and status. This is stricter than the brief.
- Part 2: guests tracking a booking with reference + token see status, service, date, locality, fee and the
  assigned practitioner, but not their address or health text (a forwarded link should not leak them). Signed-in
  customers see their own full details.
- Part 2: the wet cupping guard also strips Unicode dash punctuation and applies NFKC, so "wet–cupping" (the garbled
  variant in the brief) and full-width letters are blocked. Matching is "contains", so "Hijamah therapy" is blocked.
- Part 2: Chiropractic care and Dry cupping therapy were seeded inactive. Part 5 seeds them ACTIVE instead (new
  databases only; the seed never overwrites): they are still listed publicly only once a qualifying approved
  practitioner exists, so approving one makes the service appear.
- Part 2: possibleDuplicate = same mobile with an open booking created in the last 7 days. Bookings may be requested
  for today up to 60 days ahead.
- Part 2: Data erasure will anonymise bookings (BookingEvent is append-only and keeps the booking row).
- Part 2: Prisma 7.10.1 (`prisma-client` generator, output `src/generated/prisma`, gitignored, built on
  `npm install`), with the `@prisma/adapter-pg` driver. Password hashing uses @node-rs/argon2 2.2.2.
- Part 3: plan approved by Gursimar on 2026-12-10. Session timeouts (idle / absolute): customer 7 d / 30 d,
  practitioner 2 h / 12 h, representative 30 min / 12 h, admin 15 min / 8 h. Lockout: 5 failures lock for 1 minute,
  doubling per further failure up to 1 hour; wrong 2FA codes count too. See docs/AUTH.md.
- Part 3: Next.js 16 renamed `middleware.ts` to `proxy.ts`; the coarse gate is `src/proxy.ts`. `/admin` and `/ops`
  answer 404 to guests too (not a redirect to sign-in), so their existence is not revealed. Staff sign in at `/login`.
- Part 3: the existing `PASSWORD_MIN_LENGTH` dropped from 12 to 10 to match the Part 3 spec.
- Part 3: unverified customers can sign in; features that show bookings will require a verified email (Part 6).
- Part 3: signup with an email that already has an account shows the same "check your email" screen and emails the
  owner a short notice instead.
- Part 3: an ADMIN cannot change their own role or deactivate themselves (another ADMIN must). Customers cannot be
  turned into staff by a role change; staff are always invited. Reactivating a deactivated account is allowed (with a
  fresh TOTP code); an INVITED account that is deactivated has its invitation links revoked.
- Part 3: invitation acceptance verifies the email (the link proves it). A practitioner's PractitionerProfile is
  created in Part 5, not at invitation.
- Part 3: new dependencies otplib 13.6.0 and qrcode 1.5.4 (QR rendered server-side as SVG). The common-password list
  is SecLists 10k-most-common (MIT), vendored in `src/lib/security/commonPasswords.data.ts`.
- Part 4: Tailwind's default colours, radii and shadows are switched off in `src/app/globals.css`; only the
  CLAUDE.md palette exists as tokens (plus white, used only for text on the sage600 button).
- Part 4: fonts (Lora 600, Nunito Sans, Noto Sans Devanagari fallback) come from `next/font/google`, which downloads
  them at build time and serves them from the site. The build needs network access to Google Fonts; no font request
  goes to a third party at runtime (an e2e test checks there are no third-party requests).
- Part 4: public pages live in the `src/app/(public)` route group (header, footer, sticky mobile bar). Account and
  staff pages keep their plain `PageShell` frame but now use the new fonts and palette.
- Part 4: `/design-system` is `page.dev.tsx`, which is a route only when APP_ENV=development at build time
  (`pageExtensions` in next.config.ts), and it also calls `notFound()` outside development.
- Part 4: `/book` is an interim "request form not open yet, contact us" page (noindex, not in the sitemap) so the
  "Book a Home Visit" buttons do not lead to a 404. Part 6 replaces it.
- Part 4: the pin code check is `POST /api/coverage-check` (same-origin only, strict JSON body, rate-limit hook
  tier `coverageCheck`). It answers only `{ covered, locality }`. A GET answers 405.
- Part 4: the contact form needs a mobile number or an email (at least one), stores the message encrypted, and has a
  honeypot field: a filled honeypot gets the normal "sent" reply but nothing is saved. Rate-limit tier
  `contactMessage`. Messages are read in the operations panel (Part 7).
- Part 4: cancellation and rescheduling amounts on public pages are read from settings at request time (never
  hard-coded) and marked NEEDS CONFIRMATION.
- Part 4: the 404 page shows the request id; the error page shows Next's error digest as the reference (the server
  logs the digest with the error; a client error boundary cannot read the request id header).
- Part 4: end-to-end tests (`npm run test:e2e`, Playwright 1.63.0 + @axe-core/playwright 4.14.1, a new `e2e` CI job)
  build the app and check every public page at 375 px and 1280 px with axe (WCAG 2.2 AA + best practice), the copy
  rules (banned words, emoji, template words, gradients, blur), 44 px targets, the services visibility rule, the pin
  check, the contact form, robots.txt and sitemap.xml. `playwright-core` is pinned to 1.63.0 so axe uses the same
  version.

- Part 5: see docs/PRACTITIONERS.md. A required credential must be verified AND in date for a practitioner to qualify
  (an unverified required credential blocks, so "renewed and re-verified" is enforced). Identity verification is
  derived from verified, in-date IDENTITY credentials.
- Part 5: practitioners edit their bio, photo, display consent and availability. The display name is ADMIN-only
  because customers see it as verified.
- Part 5: status flow adds SUSPENDED -> UNDER_REVIEW so a suspended practitioner can be reviewed again. Marking
  VERIFIED needs a fresh TOTP code, a verified identity and qualification, and in-date required credentials.
- Part 5: eligibility also requires the practitioner's display consent (the customer must see their name and
  credentials before confirming). Availability is reported (AVAILABLE / UNAVAILABLE / NOT_SET) but does not block.
- Part 5: a required credential must be valid on the later of today and the visit date.
- Part 5: CSV import stores formula-like cells with a leading apostrophe; an import that contains any bad row saves
  nothing. Importing a deactivated pin code reactivates it. Deactivating a pin code keeps practitioners' service
  areas so reactivating restores them.
- Part 5: storage signing is implemented in-house (no AWS SDK). New env `STORAGE_REGION` (default `auto`).
  Server actions accept bodies up to 6 MB (`experimental.serverActions.bodySizeLimit`) for 5 MB uploads.
- Part 5: file views are GET routes that write an audit entry (required by security rule 12); they change no data.
- Part 5: the credential expiry job is `POST /api/cron/credential-expiry`; the scheduler must send POST with the
  bearer secret.

- Part 6: plan approved by Gursimar on 2026-12-10. Design in docs/BOOKINGS.md.
- Part 6: guest tracking uses the reference AND the mobile number (replacing Part 2's emailed token;
  `guestAccessTokenHash` is no longer set). A successful lookup, or sending a request, sets a signed
  30-minute `__Host-somatrix_track` cookie naming that one booking, so no reference or mobile number is ever in a URL.
- Part 6: the Privacy Notice and the charge rules are shown with a link above "Send request" and no extra tick
  box; sending records PRIVACY_NOTICE and CHARGE_RULES consent records with their versions. Part 2's required
  privacy tick was dropped to match the Part 6 spec.
- Part 6: possibleDuplicate is now same mobile + same service (or, with no service, same concern) within 24 h
  (Part 2 used 7 days). Open requests per mobile: at most 3 (any status except Completed and Cancelled).
- Part 6: serviceNotOffered also fires when free text names a service that is not publicly listed right now.
- Part 6: possibleUrgent keywords live in the new `urgentKeywords` setting (NEEDS CLINICAL REVIEW). Whole-word
  matching, so "headache" does not match "head injury".
- Part 6: "Not sure, help me choose" makes the short description (step 3) required.
- Part 6: tracking (guest and account) never shows the concern label, locality, address, contact details or
  health text. Signed-in customers see their requests only after verifying their email.
- Part 6: customers may ask to cancel or reschedule until the visit starts (not once Visit in progress); one open
  request of each type per booking (partial unique index). RESCHEDULED counts as before confirmation for charges.
- Part 6: `/book` stays noindex and out of the sitemap, as in Part 4.
- Part 6: the form returns an empty state on success and the browser then opens `/book/received` (a server
  redirect would leave the filled-in form in Next's in-memory page cache).
- Part 6: the account and staff `SignedInBar` is now a `<header>` landmark (axe "region" rule).

- Part 7: plan approved by Gursimar on 2026-12-12. Design in docs/OPERATIONS.md.
- Part 7: `/admin` is ADMIN-only everywhere (the proxy gate too); representatives work in `/ops`. Contact
  messages and data requests are in `/admin`, as the Part 7 spec lists them (Part 4's note said `/ops`).
- Part 7: an unavailable practitioner (or one with no availability set) can be assigned only after ticking
  "agreed with the practitioner by phone", which is audit-logged.
- Part 7: the address and the mobile number are revealed by separate buttons, each press audit-logged
  (`booking.view_address`, `booking.view_mobile`); opening a request writes `booking.view_details`.
- Part 7: changing the fee, service, practitioner or window clears the customer's acceptance. The fee and
  window can be changed only before confirmation (after that, reassign or reschedule).
- Part 7: arrival window is 30 minutes to 4 hours on one India-time day, in the future, within 60 days.
- Part 7: a staff reschedule clears the practitioner, window and acceptance. A staff cancellation records
  `cancelledBy = SOMATRIX` even when the reason is "customer asked" and never creates a charge: charges come only
  from a customer's change request (customers can only request changes).
- Part 7: a charge's amount is read from settings when the change request is applied (the customer saw the
  amount from settings when they asked; the two differ only if an ADMIN changed settings in between).
- Part 7: a customer's rescheduling request made before Availability checked only updates the preferred time
  (there is no status to change). A request can be applied until the visit starts, then only rejected.
- Part 7: inviting staff and saving settings now need a fresh 2FA code, like role changes and deactivation.
- Part 7: the charge waiver reason is stored as plain text (it is not in the brief's encryption list); the form
  asks for no health details.
- Part 7: new BookingEventType values COMMUNICATION_LOGGED and SERVICE_SET, and BookingEvent.noteEnc.

- Part 8: design in docs/PRACTITIONER_PORTAL.md. Plan posted 2026-12-12; Gursimar chose the completion limit on a
  card: a started visit can be completed until 24 h after the window ends (setting `completeVisitHoursAfter`).
- Part 8: new settings `startVisitMinutesBefore` (60), `startVisitHoursAfter` (2), `completeVisitHoursAfter` (24),
  editable on /admin/settings.
- Part 8: customer details still appear only from Confirmed (Part 2 decision), so an assigned but unconfirmed visit
  shows a summary only.
- Part 8: the visits list shows summaries only; details are opened one visit at a time (each opening audit-logged).
- Part 8: starting re-checks that the practitioner is still approved for the booked service. A suspended or no
  longer verified practitioner sees no visits (operations take over).
- Part 8: "Open in maps" is a Google Maps search link (sent to Google only when the practitioner taps it).
- Part 8: the outcome reason is encrypted (it may mention health); the no-payment reason and the payment reference
  are short plain text and the form asks for no health or card details.
- Part 8: VisitPayment.method and collectedAt became optional, with a CHECK constraint; StaffTask.issueKind and
  Booking.deliveredServiceId / visitOutcomeNoteEnc added (migration `20261212120000_practitioner_portal`).
- Part 8: notFound() inside a streamed page answers HTTP 200 with the not-found page (Next streaming); the e2e test
  checks the page content. No customer data is ever rendered.

- Part 9: design in docs/AFTER_VISIT_AND_PRIVACY.md. Gursimar chose on a card (2026-12-12): a guest's follow-up
  form does not show the old address (account owners only).
- Part 9: guest receipts, feedback and follow-ups use the 30-minute tracking grant from reference AND mobile.
- Part 9: the receipt PDF comes from a small in-house writer (`src/lib/pdf/textPdf.ts`, standard Helvetica,
  Latin text only), so no PDF dependency was added. Rupee amounts print as "Rs.".
- Part 9: only REGISTRATION credential numbers are printed on receipts; other credentials show title and issuer.
- Part 9: feedback comments are encrypted (the brief's list did not name them; they may mention health). The
  never-used plain `Feedback.comment` column was replaced by `commentEnc`.
- Part 9: `Booking.contactMobileE164` and `addressLineEnc` became nullable (only after anonymising or erasure,
  enforced by CHECK constraints); new `sensitiveErasedAt` and `anonymisedAt`; new DataRequestType
  `WITHDRAW_CONTACT` (migration `20261212160000_receipts_privacy`).
- Part 9: deletion and "stop contacting me" requests are completed only by carrying them out in /admin.
  Anonymising needs a fresh 2FA code and finished or cancelled bookings.
- Part 9: the data export covers the account and bookings linked to it, never bookings matched by mobile.
- Part 9: new rate-limit tiers `feedback`, `dataRequest`, `receipt`, `dataExport` (Part 11 sets the limits).
- Part 10: inventory and rules in docs/INPUT_INVENTORY.md. One shared sanitiser (`src/lib/validation/text.ts`):
  NFC (not NFKC, so names keep what people typed), control/bidi/zero-width characters removed, ZWJ/ZWNJ kept for
  Hindi, single-line fields folded onto one line. Text is cleaned silently rather than refused, except names and
  places (allowed-character rule) and the coverage CSV import (refuses odd characters so the admin can fix the file).
- Part 10: names (booking contact and patient, contact form, signup, staff invitation) allow letters and marks in
  any script, spaces and `. ' ’ -` only. Digits and symbols are refused. Practitioner display names and credential
  titles are plain text (they can hold "Dr." or degree names) and are admin-entered.
- Part 10: booking locality uses a place-name rule (letters, digits, `. , ' ’ ( ) / & -`).
- Part 10: names saved before Part 10 are not migrated; every output (React, PDF, CSV, messages, email greeting)
  is safe for any stored value, which the e2e corpus test proves with values planted in the database.
- Part 10: the 2FA QR code is an `<img>` with a `data:image/svg+xml` URL instead of inline SVG, so no `SafeHtml`
  exception exists. Part 12's CSP needs `img-src 'self' data:`.
- Part 10: route handlers that change state or use cookies need `x-somatrix-request: 1` plus Origin and Host
  matching APP_URL (`assertTrustedRouteRequest`). Only `/api/coverage-check` is such a handler today; it reads
  `X-Forwarded-Host` before `Host`, so the hosting proxy must set it to the public host.
- Part 10: malformed tracking lookups (characters a reference or mobile cannot have) answer the same generic "not
  found" as a wrong code.

- Part 11: inventory in docs/API_INVENTORY.md; headers, rate limits and Turnstile in docs/SECURITY_HEADERS.md.
- Part 11: the proxy now checks server action calls against `src/server/http/actionAccess.ts` before Next.js runs
  them (401 without a session, 404 for the wrong role or an unknown action id), using the build's
  `server-reference-manifest.json`. Without JavaScript a form posts without the action header and only the
  action's own checks apply.
- Part 11: limits as specified. Additions: `loginFailure` (counts failed sign-ins per IP; 3 in 15 minutes turns on
  Turnstile for sign-in), `mfa` 10 per 15 minutes per IP, `passwordResetIp` and `verificationResendIp` 20 an hour
  per IP beside the per-email limits, `bookingStep` 60 an hour per IP, `receipt` 30 an hour per IP, `dataExport`
  5 an hour per IP. Change requests count per booking (its reference). Staff actions have no limit of their own.
- Part 11: the login limit is one key for IP + email together (the old separate IP and email keys are gone).
- Part 11: Redis is spoken to directly (RESP over TCP/TLS, or Upstash REST over https) with no new dependency.
  If Redis is down, limits fall back to Postgres rather than failing open.
- Part 11: new env TRUSTED_IP_HEADER (required outside development), TRUSTED_PROXY_HOPS, RATE_LIMIT_REDIS_TOKEN
  (for Upstash REST), CORS_ALLOWED_ORIGINS (unused today), TURNSTILE_VERIFY_URL (development/tests only). Staging
  must now use https, like production.
- Part 11: before Part 11, the client IP was read from the first X-Forwarded-For entry, which a client can set.
  Audit-log IP hashes from earlier parts may therefore be unreliable.
- Part 11: `/security` and `/login/continue` joined the proxy gate (any role) so they redirect before rendering.
  In gated customer and practitioner areas, a request that is not a page load (a receipt PDF download, a script)
  gets 401 instead of a redirect.
- Part 11: the CSP allows one inline React script by hash (see docs/SECURITY_HEADERS.md). upgrade-insecure-requests
  is sent only when APP_URL is https.
- Part 11: no endpoint accepts a page size from the client, so "maximum page size" is met by the fixed server caps.
- Part 11: the 3-a-day per mobile limit is reached before the existing "3 open requests per mobile" rule on the same
  day; both stay.
- Part 11: the e2e tests run Turnstile with Cloudflare's public test site key, a stand-in widget served from
  challenges.cloudflare.com (so the browser enforces the CSP) and a local siteverify stand-in
  (scripts/e2e/turnstile-stub.mjs). The real widget has not been tried in this environment (Cloudflare is not
  reachable from it); try the booking form once with real keys on staging.

- Part 12: release checks and deployment guide in docs/DEPLOYMENT.md. `check:env` and `check:launch-content` run
  before every `npm run build` (prebuild) and `check:bundle` after it (postbuild), so local builds run them too.
  A local build with placeholder content needs `ALLOW_PLACEHOLDER_CONTENT=true` beside `APP_ENV=development`.
- Part 12: "development and production share a secret" is checked three ways, since one build cannot see another
  stage's dashboard: a value committed in the repository, a `.env.development(.local)` file or `--compare-with`
  file, and one-way fingerprints (`npm run check:env -- --fingerprints`) pasted into
  `SECRET_FINGERPRINTS_OTHER_ENVS`. New non-app variable `SECRET_FINGERPRINTS_OTHER_ENVS` (read by check:env only).
- Part 12: weak-value rules: placeholder words (changeme, example, your-, dummy...), random secrets at least 32 bytes
  with 12+ distinct characters, provider keys at least 16 characters and URL passwords at least 16 characters
  outside development, a password required in DATABASE_URL outside development, Cloudflare Turnstile test keys
  refused outside development, one value reused for two secrets refused everywhere.
- Part 12: the launch-content gate ignores code comments (customers never see them) and scans src (no tests or
  `.dev.tsx` pages), prisma/seed.ts and /public. Exemptions are explicit `launch-content-allow:` comments with a
  reason (the wet cupping guard, dev-only seed rows, env fallbacks that staging and production never use, the photo
  placeholder, whose slots are checked in photoSlots.ts instead). Staff-facing admin pages are scanned too.
- Part 12: outside development, errors logged with console.error/warn (Next.js's own included) lose their message,
  keeping class, code and stack frames (`src/lib/security/logScrub.ts`). Prisma logs warnings/errors as events with
  no message. `onRequestError` logs the error page reference (digest) with the request id. `console.log` is banned in
  `src` by lint.
- Part 12: the error page still shows Next's digest as the reference (a client error boundary cannot read the
  request id); the log line ties it to the request id. The 404 page shows the request id.
- Part 12: the e2e Turnstile stand-in secret is now random per run (check:bundle refused the committed one).
- Part 12: CI has a new `release-checks` job: a staging-mode build with throwaway random secrets and a Redis service
  (no database), then `check:exposed`. The `check` job runs `check:env` on `.env.example`. The e2e job builds through
  the same checks and runs `check:exposed` against its development build.
- Part 12: full-history secret scan with gitleaks 8.30.0 and trufflehog 3.92.4 (both downloaded from their GitHub
  releases and checksum-verified): clean, nothing to rotate. See docs/DEPLOYMENT.md section 11.

- Part 13: see docs/DEPENDENCIES.md. "Current Node LTS" read as Node 26 (Active LTS since 2026-10-28):
  `engines` is `>=26.15.0 <27` (latest security release) and `.nvmrc` says 26.15.0; CI reads `.nvmrc`. With
  `engine-strict`, local installs on Node 22 or 24 now fail, so update Node first.
- Part 13: TypeScript stays on 6.0.3, not 7.0: typescript-eslint (via eslint-config-next) supports only `<6.1.0`.
  Prisma stays on 7.10.1: Prisma 8 is still a release candidate.
- Part 13: the only audit finding (effect, high, under the Prisma CLI) is fixed with an `overrides` entry
  (effect 3.22.6 under `@prisma/config`), not `npm audit fix --force` (which would downgrade Prisma to 6).
- Part 13: `qrcode` replaced by `uqr` (no dependencies) for the 2FA QR code; output checked by decoding it.
- Part 13: npm 11 blocks dependency install scripts unless listed in `allowScripts`; only prisma, @prisma/engines
  and esbuild are allowed (by name, so Dependabot bumps keep working).
- Part 13: knip runs in CI (`npm run check:unused`); depcheck is run by hand only (no releases since 2023).
- Part 13: `playwright.config.ts` takes an optional `PLAYWRIGHT_CHROMIUM_EXECUTABLE` (a test-runner variable, not an
  app variable) for machines that cannot download Playwright's browser.
- Part 13: dead code removed (for example the single-key `updateSetting`, superseded by `updateSettings`).

- Part 14: see docs/SECURITY_AUDIT.md (19 checks, 18 findings, abuse tests) and docs/LAUNCH_CHECKLIST.md (founders'
  manual items with owners). `/security-review` reviews a branch diff only; with no diff on a fresh branch the
  whole codebase was reviewed by hand instead.
- Part 14: the wet cupping guard now folds look-alike letters, accents, digits used as letters and all punctuation,
  matches "wet" near "cup" in either order, and hijama in Arabic/Urdu and Devanagari script. A new migration
  replaces the database CHECK with the same rule (function `somatrix_is_wet_cupping`). A service legitimately named
  with "wet" shortly before "cup" (within 10 letters) is refused; none exists.
- Part 14: new rate-limit tier `passwordChange` (5 per 15 minutes per account).
- Part 14: `APP_ENV=development` now needs a local `APP_URL` (localhost, `*.localhost`, `*.local`, loopback or a
  private network address).
- Part 14: deleting a person's data also deletes their contact form messages (matched on the account's email or
  mobile and the erased bookings' mobile numbers). Deleted rather than blanked: every message must keep a mobile or
  an email.
- Part 14: `npm run check:logs` scans the e2e run's server log lines for personal or secret data; CI runs it after
  the e2e tests. The pre-commit secret scan runs secretlint with the Node binary directly (Windows fix).
- Part 14: the e2e API walk now tries every wrong role, not only the first.

- Staff area layout (2026-12-16): every /ops and /admin page uses `StaffFrame`, with the grouped navigation in
  `src/components/staff/staffNav.ts` (sidebar from 1024 px, a Menu button below). The list only decides which links
  show; each page still checks the role on the server. /admin is now an overview with counts only (no names or
  contact details, so not audit-logged), from `src/server/repositories/overview.ts`. Note: `.prettierignore` lists
  `coverage`, which also skips `src/app/admin/coverage/`; format it with `--ignore-path /dev/null`.

- Password Show / Hide (2026-12-17): every password goes through `Field` in `src/components/forms/Form.tsx`, which now
  renders `PasswordInput` for `type="password"` (sign in, sign up, reset, staff invitation, change password,
  disconnect Google). The button is an eye icon only (open eye while hidden, crossed-out eye while shown, at
  Gursimar's request); its screen-reader text (not aria-label, which would make it a second "Password" label) and tooltip change between "Show password" and "Hide password" (no aria-pressed, as the name already says the state) and a polite live
  message follows each tap. It hides again when the form is submitted. Spell check, autocorrect and
  auto-capitalisation are off on password boxes, so a shown password is never sent to a spelling service.
  Edge's own reveal eye is hidden in globals.css so only one toggle shows. Admins never type other people's
  passwords: staff set their own on /invite.

## TODOs

- Sign in with Google: founders create the Google OAuth clients (local and production) and set
  GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (docs/GOOGLE_SIGN_IN.md); publish the Google app before launch.
- Sign in with Google: confirm the privacy notice wording about data received from Google (NEEDS LEGAL REVIEW).

- Part 14: consider a gitleaks full-history scan in CI (it ran clean by hand in Part 12; CI uses secretlint).
- Dependencies: remove the `effect` override once Prisma ships a fixed version; move to TypeScript 7 once
  typescript-eslint supports it; take Prisma 8 once it is final (each as its own pull request).
- Founders to provide NEXT_PUBLIC_SUPPORT_PHONE and NEXT_PUBLIC_SUPPORT_EMAIL (listed in docs/PLACEHOLDERS.md).
- Part 2: a job to re-encrypt rows still on a retired key (key rotation step 3 in docs/DATABASE.md).
- Part 2: add a CI check for schema drift (`prisma migrate diff` against a shadow database).
- Part 9: privacy notice text exists as a NEEDS LEGAL REVIEW placeholder at `/privacy`; bump `PRIVACY_NOTICE_VERSION` when the reviewed text lands.
- Restyle the auth forms in `src/components/forms` and the account `PageShell` with the `src/components/ui` design (not done in Part 6).
- Founders: add real, consented photos for the photo slots (docs/PLACEHOLDERS.md).
- Part 7/8: show practitioner photos to customers only through an authorized, logged route (today only the
  practitioner and ADMIN can open them).
- At deploy: schedule `POST /api/cron/credential-expiry` and `POST /api/cron/retention` daily (docs/DEPLOYMENT.md).
- Delete replaced photos and documents from storage (old objects are kept, private, when a photo is replaced).
- Add a scheduled clean-up of expired sessions and used tokens (login already drops a user's long-dead sessions).
- Part 9+: an ADMIN way to complete or correct a visit the practitioner could not record in time (today it is
  handled by hand from the practitioner's issue).
- Marking a charge as collected (not in the Part 9 spec).
- Founders/accountant: confirm GST position and invoice rules; replace the receipt placeholders in
  `src/server/receipts/businessDetails.ts`.
- Founders/legal: set `retentionDaysSensitive` and confirm what deletion must keep (NEEDS LEGAL REVIEW).
- Anonymising does not cover unlinked guest bookings with the same mobile number (audit F-06); handled by hand
  until the founders and their lawyer decide on identity checks.
- Audit F-10: decide whether practitioners must use 2FA (recommended). Audit F-16: strip photo metadata before
  practitioner photos are ever shown to customers.
- Launch: work through docs/LAUNCH_CHECKLIST.md, then mark check 19 PASS in docs/SECURITY_AUDIT.md.
- Part 7 follow-up: a success message disappears when its step leaves the "Next steps" list after the page
  refreshes; the status line and history show the result.
- Founders: confirm adding `preload` to HSTS (Part 11 leaves it out; preloading is hard to undo).
- At deploy: set TRUSTED_IP_HEADER for the chosen host (for example cf-connecting-ip behind Cloudflare), create the
  production Redis (Upstash, India region if offered) and real Turnstile keys, then run `npm run check:headers`
  against the live site and scan it with securityheaders.com and the Mozilla Observatory (docs/SECURITY_HEADERS.md).
- Part 11 follow-up: a signed-in customer whose session expires and then submits a form gets the generic error page
  (the proxy answers the server action with 401) instead of the sign-in page.
- Founders: choose the managed Postgres provider (India region). See docs/DATABASE.md "Hosting steps".
- Founders: choose error monitoring (for example Sentry, scrubbed as in docs/DEPLOYMENT.md section 8) and an uptime
  service; neither is installed.
- Founders: replace the security.txt contact and every item `npm run check:launch-content -- --report` lists; until
  then production builds fail by design.
- Re-encryption job for rows on a retired FIELD_ENCRYPTION_KEY (still open from Part 2; key rotation step 5).
- Server-side source maps (.next/server/\*.map) are still built for stack traces; they are never served.
- WhatsApp button (2026-12-18): floating "Any queries? WhatsApp us!" link on public and customer account pages,
  shown only when `NEXT_PUBLIC_WHATSAPP_NUMBER` is set. Founders: confirm the pre-filled greeting in
  `src/lib/whatsapp.ts` (NEEDS CONFIRMATION) and set the number in each deployment's environment.
- Urgent box removed (2026-12-18): the founders asked to remove the "If this is urgent, call 112" box (example
  symptoms) from `/book` and `/book/received`. The form still has the required "not an emergency service; call 112"
  consent tick box, and the home page and footer keep their 112 notice. The request received page no longer
  repeats it; this departs from the CLAUDE.md copy rule by the founders' choice.
- Emergency notices removed (2026-12-19): the founders asked to remove every "not an emergency service" box and
  paragraph. Removed from the home page (hero line and the limits box heading), footer, sign-in pages, customer
  account help card, contact, how it works, FAQ, terms, both error pages, the copy-ready team messages and the
  request form's required tick box. The form no longer records an EMERGENCY_ACK consent; `Booking.emergencyAckAt`
  is now nullable (migration `20261219160000_emergency_ack_optional`) so older requests keep their value. Staff-only
  hints stay (the ops "possible urgent" flag and the practitioner issue form note). This departs from the CLAUDE.md
  copy rule by the founders' choice. The header now has a Home tab first; nav link padding was tightened so the
  full nav still fits on one line from 1280 px.
