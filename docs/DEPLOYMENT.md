# SOMATRIX: deployment and release safety (Part 12)

How to configure, release and run SOMATRIX safely in staging and production. Database setup details are in
[DATABASE.md](DATABASE.md). Headers, rate limits and Turnstile are in [SECURITY_HEADERS.md](SECURITY_HEADERS.md).

NEEDS CONFIRMATION: the founders choose the hosting platform, the managed Postgres provider, the Redis provider
and the monitoring tools. Nothing below depends on a particular vendor.
Step-by-step instructions for a staging copy on Koyeb are in [KOYEB.md](KOYEB.md).

## 1. Release checks

Four checks guard every release. They run automatically, and each prints names, files and rules only, never a
secret value.

| Check                          | When it runs                                       | What fails it                                                                                                                                                                                                                                             |
| ------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:env`            | Before every `npm run build` (prebuild), and in CI | `.env.example` out of step with `src/lib/env.ts`; a NEXT_PUBLIC_ variable that looks like a secret; weak, placeholder or empty values; Cloudflare test keys outside development; secrets shared between stages; placeholder content allowed in production |
| `npm run check:launch-content` | Before every build (prebuild), and in CI           | Placeholder markers, "Photo to be added", lorem ipsum, "Sample Practitioner", invented-looking testimonials or statistics, forbidden terms. Bypassed only when APP_ENV is development or staging and ALLOW_PLACEHOLDER_CONTENT=true                       |
| `npm run check:bundle`         | After every build (postbuild), and in CI           | A real secret value, a credential pattern or a server secret's name in browser-served output (`.next/static`, prerendered pages); a secret value in any repository file; any source map                                                                   |
| `npm run check:exposed`        | In CI (staging build and the e2e build)            | Any of the private paths answering anything but 404 (or a redirect to sign-in for the account area); a served source map; debug output; a private page in robots.txt or the sitemap; `/design-system` outside development                                 |

`npm run check:launch-content -- --report` prints what still has to be replaced, without failing. Until real
content is in place, **production builds fail by design**. Staging builds pass only with
`ALLOW_PLACEHOLDER_CONTENT=true`.

`npm run check:exposed` with no argument starts the existing build itself (run `npm run build` first). Give it a URL
to check a live site: `npm run check:exposed -- https://staging.example`.

Locally (Windows included): a plain `npm run build` now runs these checks too. To build with placeholder content,
put `ALLOW_PLACEHOLDER_CONTENT=true` in `.env.local` next to `APP_ENV=development`.

## 2. Environment variables

- **Set them in the hosting dashboard (the platform's secret store), never in files.** No `.env` file is deployed or
  committed. `.env.example` lists every variable with empty or placeholder values.
- **Separate values for development, staging and production.** Generate each secret fresh for each stage. Never copy
  a value between stages, and never use a value that appears in the repository (test fixtures, examples).
- Generate secrets with `openssl rand -base64 48` (SESSION_SECRET, PASSWORD_PEPPER, CRON_SECRET) and
  `openssl rand -base64 32` (FIELD_ENCRYPTION_KEY).
- Only `NEXT_PUBLIC_` variables reach the browser. They hold the site name, support phone and email and the Turnstile
  site key. Nothing secret ever gets that prefix.
- Set `NEXT_TELEMETRY_DISABLED=1` on the build machine.
- `NODE_ENV` is set by `next build` / `next start` to production. Never override it on the host.

Secret variables (one value per stage): `DATABASE_URL`, `MIGRATION_DATABASE_URL` (release step only), `SESSION_SECRET`,
`FIELD_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_OLD_KEYS`, `PASSWORD_PEPPER`, `EMAIL_API_KEY`, `STORAGE_ACCESS_KEY`,
`STORAGE_SECRET_KEY`, `TURNSTILE_SECRET_KEY`, `CRON_SECRET`, `RATE_LIMIT_REDIS_URL`, `RATE_LIMIT_REDIS_TOKEN`,
`GOOGLE_CLIENT_SECRET` (optional: Sign in with Google, docs/GOOGLE_SIGN_IN.md, with `GOOGLE_CLIENT_ID`). The list
lives in `SECRET_ENV_NAMES` in `src/lib/env.schema.ts`, and a test makes every new variable choose a side.

Stage-specific values to set:

| Variable                                                 | Staging                                                                      | Production                           |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------ |
| `APP_ENV`                                                | `staging`                                                                    | `production`                         |
| `APP_URL`                                                | `https://` staging host                                                      | `https://` public host               |
| `ALLOW_PLACEHOLDER_CONTENT`                              | `true` until real content lands, then `false`                                | `false` (the build refuses true)     |
| `TRUSTED_IP_HEADER`                                      | the header your host sets (for example `cf-connecting-ip` behind Cloudflare) | same                                 |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | a real Turnstile widget for the staging host                                 | a separate widget for production     |
| `SECRET_FINGERPRINTS_OTHER_ENVS`                         | development fingerprints                                                     | staging and development fingerprints |

### Proving stages do not share secrets

`check:env` can only compare values it can see, so each stage publishes one-way fingerprints of its secrets:

1. In staging (a one-off shell on the host, or locally with the staging values loaded), run
   `npm run check:env -- --fingerprints`. It prints a comma-separated list of 16-character hashes.
2. Do the same for development (`.env.local`).
3. In production's dashboard, set `SECRET_FINGERPRINTS_OTHER_ENVS` to both lists joined with commas.
4. The production build now fails if any production secret matches. Fingerprints are one-way and can be stored in
   the dashboard as plain configuration.

Production also fails if a secret equals any value committed in the repository, or a value in
`.env.development(.local)` beside the build. `npm run check:env -- --compare-with <file>` compares with another env
file directly.

## 3. HTTPS only

- `APP_URL` must be `https://` in staging and production (the app refuses to start otherwise).
- Turn on the platform's "redirect HTTP to HTTPS" and use its managed certificates.
- The app sends HSTS for one year with includeSubDomains (`preload` waits for the founders, see SECURITY_HEADERS.md).
- Session cookies are `__Host-` cookies with `Secure`, so they only travel over HTTPS.

## 4. Hosting, database and network

- **India region** for the app, the database, Redis and storage (for example Mumbai or Hyderabad).
- **Database**: managed PostgreSQL 16+, private networking, no public endpoint (or only the app's fixed outbound
  IPs), TLS required with `sslmode=verify-full`, least-privilege `somatrix_app` role. Steps in
  [DATABASE.md](DATABASE.md) "Hosting steps". The app refuses to start outside development if the role or TLS is not
  hardened.
- **Redis** (rate limits): a TLS URL (`rediss://` or Upstash REST over https) in an India region if offered.
- **Storage** (credential documents): a private bucket, no public access, no listing, India region. Uploads and
  backups are never stored in the web root: the app keeps nothing under `public/`, and `uploads/`, `backups/`, dumps
  and `.dev-*` folders are gitignored. Next.js does not serve directory listings.
- **/public** holds only `.well-known/security.txt` (a unit test lists what is allowed). Replace its placeholder
  contact before launch and renew `Expires` every year.
- **Scheduled jobs** (POST with `Authorization: Bearer $CRON_SECRET`), daily: `/api/cron/credential-expiry` and
  `/api/cron/retention`.

## 5. Backups and restore test

1. Turn on the provider's automated daily backups and point-in-time recovery (at least 7 days; 30 is better).
   Backups must stay in India and be encrypted.
2. Keep backups out of the app: never download dumps into the repository or the web root.
3. **Restore test, every 3 months and before launch:** restore the latest backup to a new, temporary database in the
   same region. Run `npm run db:migrate` against it as `somatrix_migrator` (it should report no pending
   migrations), count rows in a few tables (Booking, User, AuditLog), and open one booking through a staging app
   pointed at it with the production FIELD_ENCRYPTION_KEY loaded only on that temporary app (proves the encrypted
   fields decrypt). Then delete the temporary database and app. Write the date and result in the operations log.
4. The encryption keys are not in the database backup. Keep FIELD_ENCRYPTION_KEY (and retired keys) in the password
   manager as well as the dashboard: a backup without its key cannot be read.

## 6. Key rotation

Rotate a secret at once if it may have leaked, and otherwise once a year. Change it in the dashboard, then redeploy.

| Secret                                         | How to rotate                                                                                                                                                                                                                                                                                                                                                                                                           | Effect                                                                                |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `FIELD_ENCRYPTION_KEY`                         | 1. `openssl rand -base64 32`. 2. Move the current key to `FIELD_ENCRYPTION_OLD_KEYS` as `oldId:oldKey`. 3. Set the new key and a new `FIELD_ENCRYPTION_KEY_ID` (for example `k2`). 4. Redeploy. New writes use the new key id; old rows still decrypt with the retired key. 5. Remove the old key only after every row is re-encrypted (the re-encryption job is a TODO; `FieldCipher.needsRotation()` finds the rows). | None for users. Never delete a retired key while rows still use it.                   |
| `SESSION_SECRET`                               | Generate a new value and redeploy.                                                                                                                                                                                                                                                                                                                                                                                      | Signed tokens and cookies made with the old value stop working; people sign in again. |
| `PASSWORD_PEPPER`                              | Do not rotate casually: it is mixed into every password hash, so changing it makes every password fail. Rotate only after a leak, then send every account a password reset.                                                                                                                                                                                                                                             | Everyone must reset their password.                                                   |
| `CRON_SECRET`                                  | New value in the app and in the scheduler at the same time.                                                                                                                                                                                                                                                                                                                                                             | Jobs fail until both match.                                                           |
| Database passwords                             | `\password somatrix_app` (or `somatrix_migrator`) as the provider admin, then update `DATABASE_URL` / `MIGRATION_DATABASE_URL`.                                                                                                                                                                                                                                                                                         | Brief connection errors during the switch.                                            |
| `EMAIL_API_KEY`, `STORAGE_*`, Redis, Turnstile | Create a new key in the provider's console, update the dashboard, redeploy, then revoke the old key.                                                                                                                                                                                                                                                                                                                    | None if done in that order.                                                           |

## 7. Debug information is off in production

- `next build` / `next start` run with NODE_ENV=production. No browser source maps are built
  (`productionBrowserSourceMaps: false`) and `check:bundle` / `check:exposed` fail if a `.map` file is built or served.
  Server-side maps stay inside `.next/server`, which is never served.
- There are no debug, test or seed routes. The seed is a terminal command (`npm run db:seed`) and adds sample
  practitioners only when APP_ENV=development. `/design-system` is built only when APP_ENV=development.
- Error pages show a generic message and a reference. For page errors the reference is Next.js's error digest, and
  the server logs one line `[request-error] reference=<digest> request=<request id> route=… error=<class>`, so support
  can find the request from what the customer reads out. The 404 page shows the request id itself.
- Stack traces and database errors never reach the browser (Next.js replaces server error messages with the digest;
  route handlers and server actions return generic errors).
- Logs: outside development, any error passed to `console.error`/`console.warn` (including Next.js's own error logging)
  is reduced to its class name, code and stack frames, without the message, because messages can quote form input or
  database arguments (`src/lib/security/logScrub.ts`). Prisma logs only warnings and errors, as events, as one line
  with no message or query. Query logging is never on. `console.log` is banned in `src` by lint.

## 8. Error monitoring

Not installed yet (NEEDS CONFIRMATION: the founders pick a tool, for example Sentry). When adding it, put it behind
an adapter in `src/lib/providers`, read its DSN through `src/lib/env.ts` (it is not secret but is per stage), and:

- Send no personal data: turn off `sendDefaultPii`, IP collection, request bodies, cookies, headers and query strings.
- Scrub in `beforeSend`: drop `event.request.data`, `cookies`, `headers` and `query_string`; drop exception messages
  (keep the type and stack frames); drop breadcrumbs from console and fetch. No addresses, mobile numbers or free text
  must ever leave the server.
- Turn off session replay and any browser screen recording. Add the tool's host to the CSP `connect-src` only if a
  browser SDK is used (prefer server-only).
- Tag events with `request_id` and the error digest so they match the logs.
- Host the data in a region the founders accept, and set retention to 30 days or less.

## 9. Uptime monitoring

Use an external uptime service (NEEDS CONFIRMATION: which one). Check every 1 to 5 minutes from India:

- `GET https://<host>/` expects 200 and the text "Book a Home Visit".
- `GET https://<host>/robots.txt` expects 200 (cheap, no database).
- Alert the founders by SMS or email after two failures in a row. Watch the certificate expiry too.
- Do not point monitors at signed-in pages or the cron routes.

## 10. Launch checklist

1. `npm run check:launch-content -- --report` shows nothing (all of docs/PLACEHOLDERS.md is done), and
   `ALLOW_PLACEHOLDER_CONTENT=false`.
2. Content typed into the admin panel is reviewed by hand: service descriptions, concerns, settings (charges, urgent
   keywords, retention). The build cannot see the database. Production must have no "Sample Practitioner" records
   (the seed adds them only in development).
3. Separate production secrets, with `SECRET_FINGERPRINTS_OTHER_ENVS` set; the build log shows `check:env passed`.
4. Real Turnstile keys, `TRUSTED_IP_HEADER` set for the host, Redis in TLS.
5. `npm run check:exposed -- https://<host>` and `npm run check:headers -- https://<host>` pass against the live site.
6. A backup restore test has passed.
7. Error and uptime monitoring are on, with personal data scrubbed.
8. security.txt has a real contact.

## 11. Secret scan of the git history

Run before launch and after any suspected leak:

```sh
gitleaks git --log-opts="--all" --redact .
trufflehog git file://. --no-verification
```

Part 12 scan (2026-12-12): all 26 commits, every branch and pull request ref, with gitleaks 8.30.0 and trufflehog
3.92.4. Gitleaks found nothing. Trufflehog reported 6 hits, all the same made-up test URL
(`somatrix_app:pass@db.example.com` in `src/lib/env.schema.test.ts`), which is not a real credential. **Nothing needs
rotating.**

If a scan ever finds a real secret, deleting it from the code is not enough: it stays in the history and in every
clone. Rotate it first (section 6), then remove it.
