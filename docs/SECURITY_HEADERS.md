# Security headers, rate limits and bot checks (Part 11)

The endpoint list and per-endpoint rules are in `docs/API_INVENTORY.md`. This file covers the parts that
apply to every response.

## Security headers

Set in `src/proxy.ts` for every page and API route (with a per-request CSP nonce), and in
`next.config.ts` for static files the proxy does not see. Values live in
`src/lib/security/securityHeaders.ts`.

| Header                       | Value                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content-Security-Policy      | `default-src 'self'; script-src 'self' 'nonce-…' <React shell hash> https://challenges.cloudflare.com; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; manifest-src 'self'; worker-src 'self'; upgrade-insecure-requests` (pages) |
| Content-Security-Policy      | `default-src 'none'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; sandbox` (API routes)                                                                                                                                                                                                                                                                                                 |
| Strict-Transport-Security    | `max-age=31536000; includeSubDomains` (no `preload` until the founders confirm)                                                                                                                                                                                                                                                                                                                                         |
| X-Content-Type-Options       | `nosniff`                                                                                                                                                                                                                                                                                                                                                                                                               |
| Referrer-Policy              | `strict-origin-when-cross-origin` (`no-referrer` on `/verify-email`, `/reset-password`, `/invite`)                                                                                                                                                                                                                                                                                                                      |
| Permissions-Policy           | camera, microphone, geolocation, payment, usb (and topics) disabled                                                                                                                                                                                                                                                                                                                                                     |
| Cross-Origin-Opener-Policy   | `same-origin`                                                                                                                                                                                                                                                                                                                                                                                                           |
| Cross-Origin-Resource-Policy | `same-origin`                                                                                                                                                                                                                                                                                                                                                                                                           |
| X-Frame-Options              | `DENY`                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Cache-Control                | `no-store, max-age=0` on every page and API response (static files keep Next.js's immutable caching)                                                                                                                                                                                                                                                                                                                    |
| X-Powered-By                 | never sent (`poweredByHeader: false`, and stripped in the proxy)                                                                                                                                                                                                                                                                                                                                                        |

Notes:

- **Nonce**: 128 random bits per request. Next.js reads it from the request's CSP header and adds it to
  its own scripts. No `'unsafe-inline'` or `'unsafe-eval'` for scripts in production; `next dev` adds
  `'unsafe-eval'` and inline styles because React's dev tools need them.
- **React shell hash**: pages are partly prerendered, and React writes one fixed inline script into the
  prerendered shell before any request exists, so it cannot carry the nonce. It is allowed by its
  SHA-256 hash instead. A React upgrade that changes it makes `tests/e2e/securityHeaders.spec.ts` and
  `npm run check:headers` fail, which is the signal to update `REACT_SHELL_SCRIPT_HASHES`.
- **Styles**: `style-src 'self'` with no inline styles; the site uses one stylesheet.
- **upgrade-insecure-requests** is sent only when APP_URL is https (always in staging and production; the
  env check enforces https there). On a plain-http local build Chrome would upgrade redirects to https.
- **Pages are rendered per request** (the nonce is new each time), so HTML is never cached.

## Rate limits

All limits are in `src/server/security/rateLimitConfig.ts` (sliding windows). The store is Redis when
`RATE_LIMIT_REDIS_URL` is set (required in staging and production; `redis://`, `rediss://` or Upstash's
`https://` REST URL with `RATE_LIMIT_REDIS_TOKEN`), otherwise the `RateLimitHit` Postgres table, so local
development needs no Redis. If Redis is unreachable, attempts are counted in Postgres (limits never fail
open). The daily retention job deletes Postgres rows older than two days.

The client IP comes only from `TRUSTED_IP_HEADER` (for example `cf-connecting-ip` behind Cloudflare, or
`x-forwarded-for` with `TRUSTED_PROXY_HOPS`). IPs, emails, mobile numbers and references are hashed
before they are used as keys.

Route handlers answer **429** with `Retry-After`. Server actions show the same plain message with the
wait time in the form.

## Cloudflare Turnstile

On the booking form (last step), the contact form, sign-up, the tracking lookup, and sign-in after 3 failed
attempts from one IP in 15 minutes. The widget (`src/components/forms/BotCheck.tsx`) loads only from
`https://challenges.cloudflare.com`; the server checks every token with siteverify
(`src/lib/providers/botCheck.ts`), including the hostname and the form's action outside development.
Without `TURNSTILE_SECRET_KEY` (development only) the check is skipped and the widget is hidden.

## Checking the headers

Locally, against a running production build:

```
npm run build
npm run start            # in another terminal
npm run check:headers    # or: npm run check:headers -- http://localhost:3000
```

On the live site after a deploy:

```
npm run check:headers -- https://<your-domain>
```

Then check with two independent scanners (both are free and only read public headers):

1. **securityheaders.com**: open https://securityheaders.com, enter `https://<your-domain>`, tick "Hide
   results" so the scan is not listed publicly, and scan. Expect an **A** (an A+ needs nothing more than
   what is set here; the site may note that the CSP has a hash, which is expected).
2. **Mozilla Observatory**: open https://developer.mozilla.org/en-US/observatory, enter your domain and
   scan. Expect **A+** or **A**. It may suggest HSTS `preload`; leave that until the founders confirm,
   because preloading is hard to undo.

Run both against the booking page too (`https://<your-domain>/book`), since it loads Turnstile. If a
scanner reports a missing header, check that the host or CDN is not stripping or overriding it.
