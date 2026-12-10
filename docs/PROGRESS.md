# SOMATRIX: progress

Tick a part when it is done (lint, typecheck and tests pass). See CLAUDE.md for the working agreement.

- [x] Part 1: Scaffold and secrets baseline
- [x] Part 2: Database
- [x] Part 3: Auth and access control
- [ ] Part 4: Design system and public site
- [ ] Part 5: Services, coverage areas, practitioner records
- [ ] Part 6: Booking request and tracking
- [ ] Part 7: Operations panel
- [ ] Part 8: Practitioner portal and visit completion
- [ ] Part 9: Receipts, feedback, follow-up, privacy rights
- [ ] Part 10: Input safety
- [ ] Part 11: API hardening
- [ ] Part 12: Config and deployment hardening
- [ ] Part 13: Dependencies
- [ ] Part 14: Security audit

## Assumptions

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
- Part 2: Chiropractic care and Dry cupping therapy are seeded inactive. An ADMIN activates them, and they are listed
  publicly only once an eligible approved practitioner exists.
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

## TODOs

- Part 12/13: pin GitHub Actions to commit SHAs (currently actions/checkout@v5 and actions/setup-node@v5 tags).
- Part 12: set NEXT_TELEMETRY_DISABLED=1 in deployment (already set in CI), and add security headers (CSP, HSTS, etc.).
- CI uses secretlint only; consider adding gitleaks (full git history scan) in CI. Locally the hook prefers gitleaks when installed.
- Founders to provide NEXT_PUBLIC_SUPPORT_PHONE and NEXT_PUBLIC_SUPPORT_EMAIL (listed in docs/PLACEHOLDERS.md).
- Part 2: a job to re-encrypt rows still on a retired key (key rotation step 3 in docs/DATABASE.md).
- Part 2: add a CI check for schema drift (`prisma migrate diff` against a shadow database).
- Part 6: booking status transition table and guards. Part 2 only creates REQUEST_RECEIVED.
- Part 10: set `possibleUrgent` from the booking text (Part 2 leaves it false).
- Part 11: replace the `rateLimit(tier, key)` stub in `src/server/security/rateLimit.ts` with the Redis
  implementation (it is already called on login, signup, reset, verification resend, invitation acceptance and 2FA).
- Part 4/9: the signup form links to `/privacy`, which does not exist yet (privacy notice text, NEEDS LEGAL REVIEW).
- Part 5/9: call `assertFreshTotp` in practitioner verification and charge waiver actions when they are built
  (`can()` already limits both to ADMIN).
- Part 6: require `emailVerifiedAt` before showing a customer their bookings.
- Part 12: add a scheduled clean-up of expired sessions and used tokens (login already drops a user's long-dead sessions).
- Founders: choose the managed Postgres provider (India region). See docs/DATABASE.md "Hosting steps".
