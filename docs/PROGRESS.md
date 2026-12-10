# SOMATRIX: progress

Tick a part when it is done (lint, typecheck and tests pass). See CLAUDE.md for the working agreement.

- [x] Part 1: Scaffold and secrets baseline
- [ ] Part 2: Database
- [ ] Part 3: Auth and access control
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

## TODOs

- Part 12/13: pin GitHub Actions to commit SHAs (currently actions/checkout@v5 and actions/setup-node@v5 tags).
- Part 12: set NEXT_TELEMETRY_DISABLED=1 in deployment (already set in CI), and add security headers (CSP, HSTS, etc.).
- CI uses secretlint only; consider adding gitleaks (full git history scan) in CI. Locally the hook prefers gitleaks when installed.
- Founders to provide NEXT_PUBLIC_SUPPORT_PHONE and NEXT_PUBLIC_SUPPORT_EMAIL (listed in docs/PLACEHOLDERS.md).
