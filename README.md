# SOMATRIX

Care That Comes to You. A website for requesting qualified therapy and rehabilitation
professionals to visit customers at home in Delhi and Delhi NCR. In-person home visits only.

The full product brief and rules are in [CLAUDE.md](CLAUDE.md). Build progress is tracked in
[docs/PROGRESS.md](docs/PROGRESS.md); placeholders that need real content are listed in
[docs/PLACEHOLDERS.md](docs/PLACEHOLDERS.md).

## Requirements

- Node.js 26 LTS (26.15.0 or newer 26.x, see `.nvmrc`), with the npm it ships (11.x)
- Git
- Optional but recommended: [gitleaks](https://github.com/gitleaks/gitleaks) for the pre-commit
  secret scan (without it the hook falls back to secretlint)
- PostgreSQL (from Part 2 onward)

## Local setup

1. Install dependencies (this also installs the git pre-commit hook):

   ```sh
   npm ci
   ```

2. Create your local env file and fill it in:

   ```sh
   cp .env.example .env.local
   ```

   Generate the secrets with:

   ```sh
   openssl rand -base64 48   # SESSION_SECRET, PASSWORD_PEPPER, CRON_SECRET
   openssl rand -base64 32   # FIELD_ENCRYPTION_KEY (must decode to exactly 32 bytes)
   ```

   With `APP_ENV=development` only the core variables are required. Provider keys (email,
   storage, Turnstile, Redis, cron) and the public support contact values are required when
   `APP_ENV` is `staging` or `production`.

3. Start the dev server:

   ```sh
   npm run dev
   ```

   Open http://localhost:3000. If a variable is missing or malformed the server stops at start-up
   and lists which variables to fix (values are never printed).

## Scripts

| Command                        | What it does                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| `npm run dev`                  | Start the dev server                                                                 |
| `npm run build`                | Production build (runs the release checks below first and after)                     |
| `npm start`                    | Run the production build                                                             |
| `npm run lint`                 | ESLint (no warnings allowed)                                                         |
| `npm run typecheck`            | Generate route types and run `tsc --noEmit`                                          |
| `npm test`                     | Run Vitest once                                                                      |
| `npm run format`               | Format with Prettier                                                                 |
| `npm run secret-scan:all`      | Scan every file for secrets with secretlint                                          |
| `npm run check:env`            | Audit the environment (runs before build)                                            |
| `npm run check:launch-content` | Fail on placeholder or forbidden content (runs before build; `-- --report` lists it) |
| `npm run check:bundle`         | Fail if a secret or source map is in the build (runs after build)                    |
| `npm run check:exposed`        | Start the build and check no private file or debug output is served                  |

A local `npm run build` with today's placeholder content needs `ALLOW_PLACEHOLDER_CONTENT=true` next to
`APP_ENV=development` in `.env.local` (see docs/DEPLOYMENT.md).

## Configuration and secrets

- Server code reads configuration only through `src/lib/env.ts` (`import { env } from "@/lib/env"`).
  It imports `server-only`, so the build fails if client code imports it. ESLint blocks
  `process.env` everywhere else.
- Browser code uses `src/lib/public-env.ts` (`publicEnv`), which holds only `NEXT_PUBLIC_` values.
  Never put a secret in a `NEXT_PUBLIC_` variable.
- `.env*` files are git-ignored except `.env.example`, which holds placeholders only.
- A pre-commit hook (husky + lint-staged) runs a secret scan on staged files, then ESLint and
  Prettier. CI runs install, secret scan, lint, typecheck and tests on every push.

## Folder layout

```
src/app          routes and UI
src/components   shared UI components
src/server       services, repositories, authorization (database access only via repositories)
src/lib          env, security, providers (external service adapters), utils
prisma/          database schema and migrations (Part 2)
docs/            progress, placeholders and other project docs
scripts/         terminal scripts (secret scan; first-admin script later)
```
