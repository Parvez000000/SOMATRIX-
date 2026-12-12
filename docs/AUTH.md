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

## Email in development

Without `EMAIL_API_KEY` in development, emails are written to the gitignored `.dev-outbox/` folder (never to
the console, because they contain sign-in links).
