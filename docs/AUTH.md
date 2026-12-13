# SOMATRIX: authentication and access control (Part 3)

## Accounts

| Who            | How the account is created                                                | Two-step verification   |
| -------------- | ------------------------------------------------------------------------- | ----------------------- |
| Customer       | Optional self signup at `/signup` (a visit can be requested without one)  | Not offered             |
| Practitioner   | Invitation from an ADMIN only                                             | Optional                |
| Representative | Invitation from an ADMIN only                                             | Required before any use |
| Admin          | First one: `npm run create-admin` in a terminal. Others: ADMIN invitation | Required before any use |

There is no public staff or admin registration, and no form lets anyone pick their own role.

## Tokens and timeouts

All tokens are 256-bit random values; only a SHA-256 hash is stored. Links in emails open a page with a
button: opening a link (GET) never changes anything.

| Token / session           | Lifetime                                             |
| ------------------------- | ---------------------------------------------------- |
| Email verification        | 24 hours, single use                                 |
| Staff invitation          | 48 hours, single use (re-inviting revokes old links) |
| Password reset            | 30 minutes, single use                               |
| Half-finished 2FA sign-in | 10 minutes                                           |
| Customer session          | 7 days idle, 30 days absolute                        |
| Practitioner session      | 2 hours idle, 12 hours absolute                      |
| Representative session    | 30 minutes idle, 12 hours absolute                   |
| Admin session             | 15 minutes idle, 8 hours absolute                    |

The values live in `src/server/auth/policy.ts` (code, not the settings table: they are security controls).

Session cookie: `__Host-somatrix_session`, HttpOnly, Secure, SameSite=Lax, Path=/. A new session is issued on
login, after 2FA and after a password change. A role change or deactivation revokes all of that user's
sessions; so does a password reset. "Sign out of all devices" is on `/security`.

## Passwords and lockout

- 10 to 128 characters, checked against the 10,000 most common passwords (and simple variations), and not the
  account's own email or name. argon2id (19 MiB, 2 passes, unique salt) with `PASSWORD_PEPPER` as the secret.
- Every failed sign-in shows the same message. Wrong passwords and wrong 2FA codes count together: 5 failures
  lock the account for 1 minute, each further failure doubles the lock, up to 1 hour. A successful sign-in or a
  password reset clears it. Lockouts are audit-logged.

## Two-step verification

TOTP (6 digits, 30 seconds, one step of clock drift allowed), with the secret encrypted at rest and each
accepted time step stored so a code cannot be used twice. 10 recovery codes (HMAC-hashed, single use) are
shown once. Changing a role, deactivating a user, waiving a charge and verifying a practitioner need a fresh
code typed into the same form (`assertFreshTotp`).

## Authorization

- `src/server/authz/can.ts` holds the only policy: `can(actor, action, resource)`, deny by default. Staff
  roles that need 2FA are denied everything until it is passed. The full role x action x own/other matrix is
  tested in `src/server/authz/can.test.ts`.
- `src/proxy.ts` (Next.js 16's name for middleware) is a coarse first gate: `/admin` for ADMIN only and `/ops`
  for ADMIN and REPRESENTATIVE (Part 7; 404 for everyone else, guests included), `/practitioner` for PRACTITIONER, `/account` for
  CUSTOMER. Every page, server action and repository checks again.
- Objects an actor may not know about answer 404, not 403.
- Staff areas are noindex (`X-Robots-Tag` and metadata), not linked from the public site and not listed in
  `robots.txt` or a sitemap.
- Server actions reject unexpected form fields (so a smuggled `role` fails) and check the request's Origin
  (CSRF), on top of SameSite=Lax cookies and Next.js's own server action origin check.

## Audit log

Written for: sign-in success and failure, lockout, password change and reset, 2FA enable/disable/recovery
code use and regeneration, invitations sent and accepted, role changes, deactivation and reactivation, sign
out of all devices, and every staff view of a customer's address or mobile number. Entries hold ids and codes
only, never emails, passwords, tokens or IP addresses (IPs are stored as a keyed hash).

## Sign in with Google (customers only)

Added after Part 14; setup steps for the founders are in docs/GOOGLE_SIGN_IN.md.

- **Who:** CUSTOMER accounts only. ADMIN, REPRESENTATIVE and PRACTITIONER accounts keep email + password (+ 2FA),
  because Google sign-in would skip the two-step codes that admins and reps need. A staff email coming back from
  Google is refused with a clear message and audit-logged (`login.failure`, `method: GOOGLE`, `reason: STAFF`).
- **Protocol:** OpenID Connect authorization code flow with PKCE (S256), `state` and `nonce`; scopes `openid email
profile` only. No new dependencies (`src/lib/providers/google.ts`, pure parts in `src/lib/security/oauthFlow.ts`).
  The ID token comes straight from Google's token endpoint over TLS in exchange for the client secret, so (OIDC Core
  3.1.3.7 item 6) TLS stands in for the signature check; issuer, audience, authorized party, expiry, issue time and
  nonce are all checked, and Google must say `email_verified`.
- **No state change on GET:** "Continue with Google" is a POST (`googleStartAction`) that stores the state, PKCE
  verifier, nonce and return path in a signed (HMAC, key derived from SESSION_SECRET), HttpOnly, `__Host-` cookie
  for 10 minutes, then redirects to Google. Google returns to `/login/google` (GET), which only shows a form that
  posts the code (automatically with JavaScript). `googleFinishAction` acts only when `state` matches this browser's
  flow cookie, which stops login CSRF; the cookie is single use.
- **Matching:** by Google's stable subject id (`OAuthIdentity`, unique per provider and per user), never by email
  alone. First sign-in with an email that already has a CUSTOMER account links Google to it (`oauth.linked`). If that
  account had never confirmed its email, its password is removed, its open links are spent and its sessions revoked
  (`passwordRemoved: true`), so someone who signed up with another person's address cannot keep it. A customer
  already linked to a different Google account is refused.
- **New customers** finish a short form at `/signup/google` (name, optional mobile, privacy notice consent). The
  identity waits in a signed 15-minute cookie; nothing is stored until they submit. The account is created with a
  confirmed email and no password.
- **Sessions:** the same customer session as a password sign-in (new token, previous one revoked). If a customer has
  turned on 2FA they still pass it. Google sign-in neither checks nor counts towards the password lockout.
- **Passwords:** a Google-only customer can add a password through "Forgot your password" (reset links are sent to
  customers who have Google linked even without a password). On `/security` a customer can disconnect Google only by
  typing their current password (`oauth.unlinked`), so they are never locked out.
- **Privacy:** anonymising a customer deletes their linked identities; their data export lists them.
- **Config:** `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, optional in every APP_ENV but only as a pair.
  `GOOGLE_OAUTH_TEST_URL` (development only) points at the e2e stand-in `scripts/e2e/google-stub.mjs`.
- **CSP:** `form-action` also allows `https://accounts.google.com`, for the no-JavaScript redirect after the POST.

## Email in development

Without `EMAIL_API_KEY` in development, emails are written to the gitignored `.dev-outbox/` folder (never to
the console, because they contain sign-in links).
