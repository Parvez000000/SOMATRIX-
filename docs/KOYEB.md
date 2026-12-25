# SOMATRIX on Koyeb: step by step

How to put a **staging** (test) copy of the site on Koyeb, from a Windows computer. Checked against Koyeb's and the
other providers' public pages on 2026-12-25; menus and prices change, so look for the closest match.

The image, the database scripts and the start-up checks were tested locally with a stand-in for the database's TLS
proxy. They have not been run on a real Koyeb or Neon account yet.

## Read this first

- **Cost.** Koyeb's pricing page lists no free plan for new accounts. The lowest plan is Pro at $29 a month, which
  includes $10 of compute. The server size below costs about $5.40 a month, so it fits inside that. A card is needed.
- **No India region.** Koyeb runs in Singapore, Tokyo, Frankfurt, Paris and the USA. The project brief asks for
  hosting in India, and customers' addresses and health details would pass through Singapore. That is fine for
  staging with made-up data. Before real customers, the founders and a lawyer should decide whether it is acceptable.
- **Staging, not production.** A production build fails on purpose while placeholder text and photos remain
  (`npm run check:launch-content -- --report` lists them). Staging allows them.
- **Do not use the Free server size** if your account offers it: it is only in Frankfurt or Washington, and the image
  is about as big as its whole disk.

## 1. Create the accounts

| Account    | Used for                          | Choose                                                                  |
| ---------- | --------------------------------- | ----------------------------------------------------------------------- |
| Koyeb      | Runs the site                     | Pro plan                                                                |
| Neon       | PostgreSQL database               | Free plan, region **AWS Asia Pacific (Singapore)**, PostgreSQL 16 or 17 |
| Upstash    | Redis, for rate limits            | Free database, region **Singapore**                                     |
| Cloudflare | Turnstile (bot check) and storage | One Turnstile widget and one private R2 bucket                          |
| Resend     | Emails                            | Free plan                                                               |

Collect these values in a password manager as you go:

- **Neon:** create a project, then a database named exactly `somatrix`. Under **Connect**, pick that database, turn
  **Connection pooling off** and copy the connection string. This is the admin string.
- **Upstash:** copy the `rediss://` connection URL (two s's).
- **Cloudflare R2:** create a bucket and leave public access off. Create an API token with **Object Read & Write** for
  that bucket only. Copy the Access Key ID, the Secret Access Key and the endpoint
  `https://<account id>.r2.cloudflarestorage.com`.
- **Cloudflare Turnstile:** add a widget. For the hostname use `koyeb.app` for now (you narrow it in step 5). Copy the
  site key and the secret key.
- **Resend:** create an API key. Until you verify your own domain, Resend only delivers to your own account's email
  address, sent from `onboarding@resend.dev`.

## 2. Make the secrets

In PowerShell, in the project folder:

```powershell
git checkout main
git pull
npm install
node -e "const c=require('crypto');for(const n of ['SESSION_SECRET','PASSWORD_PEPPER','CRON_SECRET','FIELD_ENCRYPTION_KEY'])console.log(n+'='+c.randomBytes(32).toString('base64'));for(const n of ['migrator password','app password'])console.log(n+': '+c.randomBytes(24).toString('base64url'))"
```

Save all six lines in the password manager. Do not reuse the values from your `.env.local`. If
`FIELD_ENCRYPTION_KEY` is lost, the encrypted addresses can never be read again.

## 3. Prepare the database

`psql` comes with PostgreSQL on your computer. If PowerShell cannot find it, use the full path, for example
`& "C:\Program Files\PostgreSQL\16\bin\psql.exe"`.

1. Create the two database users. Paste your Neon **admin** string:

   ```powershell
   psql "<Neon admin string>" -v db=somatrix -f scripts/db/roles.sql
   ```

2. Set their passwords (Neon does not support `\password`). Open `psql "<Neon admin string>"` and type:

   ```sql
   ALTER ROLE somatrix_migrator PASSWORD '<migrator password>';
   ALTER ROLE somatrix_app PASSWORD '<app password>';
   \q
   ```

3. Create the tables and starting data. `<host>` is the part between `@` and `/` in the Neon string:

   ```powershell
   $env:APP_ENV="staging"
   $env:MIGRATION_DATABASE_URL="postgresql://somatrix_migrator:<migrator password>@<host>/somatrix?sslmode=verify-full"
   npm run db:migrate
   npm run db:seed
   ```

   The last line should say `Seeded 3 services, 8 concerns and 12 settings.` Do not skip the `APP_ENV` line: without it
   the seed takes `development` from your `.env.local` and adds sample practitioners.

4. **Close this PowerShell window**, so later commands do not touch the staging database by mistake.

## 4. Create the service on Koyeb

1. In Koyeb, click **Create Web Service**, then **GitHub**. Allow Koyeb to read the `SOMATRIX-` repository.
2. Choose the repository and the branch `main`.
3. **Builder: choose Dockerfile**, not Buildpack. The site needs Node 26, and Koyeb's buildpack page lists versions
   only up to 24.
4. **Instance:** Eco, **eco-small** (1 GB memory). **Region:** Singapore.
5. **Exposed port:** `8000`, HTTP, path `/`.
6. **Environment variables:** click **Bulk Edit**, paste this and fill in every `<...>`:

   ```
   APP_ENV=staging
   APP_URL=https://<your koyeb address>
   ALLOW_PLACEHOLDER_CONTENT=true
   TRUSTED_IP_HEADER=x-forwarded-for
   DATABASE_URL=postgresql://somatrix_app:<app password>@<host>/somatrix?sslmode=verify-full
   SESSION_SECRET=<from step 2>
   PASSWORD_PEPPER=<from step 2>
   CRON_SECRET=<from step 2>
   FIELD_ENCRYPTION_KEY=<from step 2>
   FIELD_ENCRYPTION_KEY_ID=k1
   RATE_LIMIT_REDIS_URL=<Upstash rediss:// URL>
   TURNSTILE_SECRET_KEY=<Turnstile secret key>
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=<Turnstile site key>
   STORAGE_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   STORAGE_BUCKET=<bucket name>
   STORAGE_ACCESS_KEY=<R2 access key id>
   STORAGE_SECRET_KEY=<R2 secret access key>
   EMAIL_API_KEY=<Resend API key>
   EMAIL_FROM=SOMATRIX <onboarding@resend.dev>
   NEXT_PUBLIC_SUPPORT_PHONE=<support phone>
   NEXT_PUBLIC_SUPPORT_EMAIL=<support email>
   NEXT_PUBLIC_WHATSAPP_NUMBER=<WhatsApp number>
   ```

   In `EMAIL_FROM`, keep the `<` and `>` around the address. Never add `MIGRATION_DATABASE_URL` here: the running site
   must not have it. Set the secret ones (database, keys, tokens) as Koyeb **Secrets** if the form offers it.

7. If the form does not show your address yet, type `https://placeholder.koyeb.app` for `APP_URL` and correct it next.
8. Click **Deploy**. The build takes a few minutes.

## 5. Set the real address

1. Copy the site's address from the service page. It ends in `.koyeb.app`.
2. In the service's **Settings**, set `APP_URL` to it exactly: `https://`, no slash at the end. Click **Deploy**.
3. In Cloudflare Turnstile, replace the hostname `koyeb.app` with the full address (without `https://`).

`APP_URL` and every `NEXT_PUBLIC_` value are built into the pages, so changing one needs a new **build**, not only a
restart.

## 6. Create the first admin

In a **new** PowerShell window in the project folder:

```powershell
$env:DATABASE_URL="postgresql://somatrix_app:<app password>@<host>/somatrix?sslmode=verify-full"
$env:PASSWORD_PEPPER="<the same PASSWORD_PEPPER as on Koyeb>"
npm run create-admin
```

The pepper must match Koyeb's exactly, or the password will not work on the site. Close the window afterwards. Then
sign in at `https://<your koyeb address>/login` and set up two-step verification.

## 7. Check it works

1. The home page opens and shows the services.
2. In **Admin, Coverage**, add a pin code you really serve. Then make a test request on `/book` with made-up details.
3. The request appears in the staff queue.
4. In PowerShell: `npm run check:exposed -- https://<your koyeb address>` and
   `npm run check:headers -- https://<your koyeb address>`.

## 8. Later

- **Updates.** Koyeb rebuilds when `main` changes. If a change adds a database migration, run step 3.3 (without the
  seed) **before** merging it.
- **Daily jobs.** `/api/cron/credential-expiry` and `/api/cron/retention` must each be called once a day with POST and
  the header `Authorization: Bearer <CRON_SECRET>`. The Koyeb pages checked show no scheduler, so this needs an outside
  one. Set it up before real practitioners are approved.
- **Own domain.** Koyeb, **Domains**: add `www.<domain>`, create the CNAME record it shows, wait for **Active**, then
  repeat step 5 with the new address. Koyeb does not send `http://` visitors to `https://` on your own domain, so
  sort that out before launch.
- **Google sign-in.** Add `https://<address>/login/google` in Google Cloud (docs/GOOGLE_SIGN_IN.md), then set
  `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on Koyeb.
- **Production.** A second Koyeb service with its own database and new secrets, after docs/LAUNCH_CHECKLIST.md is done.

## If something goes wrong

| What you see                                                    | What to do                                                                                    |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Build: `Unsupported engine` or a Node version error             | The builder is Buildpack. Change it to Dockerfile.                                            |
| `check:env failed` in the build or runtime log                  | The lines below it name each variable to fix.                                                 |
| `Refusing to start: database access is not hardened`            | `DATABASE_URL` uses the admin user. Use `somatrix_app`.                                       |
| `Could not verify database privileges at start-up`, page errors | Wrong host or password in `DATABASE_URL`, or step 3 was not finished.                         |
| The bot check fails on forms                                    | The Turnstile hostname does not match, or the site key was changed without a new build.       |
| Forms are refused, though pages open                            | `APP_URL` is not exactly the address in the browser.                                          |
| Admin password is refused                                       | `PASSWORD_PEPPER` was different when the admin was created.                                   |
| Emails do not arrive                                            | Before your domain is verified, Resend only sends to your own Resend account's email address. |
