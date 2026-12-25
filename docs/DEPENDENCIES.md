# Dependencies (Part 13)

How SOMATRIX keeps its npm dependencies small, current and safe, and what Part 13 changed. Checked on 2026-12-12.

## Rules

- Versions are exact (`.npmrc`: `save-exact=true`, `engine-strict=true`). The lockfile (`package-lock.json`) is
  committed and CI installs with `npm ci` only.
- Node.js 26 LTS ("Lithium", Active LTS since 2026-10-28, supported until 2029-04-30): `"engines": { "node":
">=26.15.0 <27" }` and `.nvmrc` (CI reads it). 26.15.0 is the latest security release. npm 11 ships with it.
- Dependency install scripts are blocked by npm 11 unless listed in `allowScripts` in `package.json`. Only three are
  allowed, by name: `prisma` (Node version check), `@prisma/engines` (fetches the Prisma schema engine) and `esbuild`
  (checks its platform binary; used by tsx and Vitest). A new package with an install script is skipped until
  someone reviews it with `npm install-scripts ls` and approves it.
- CI fails on any high or critical advisory in production dependencies (`npm run audit:prod`, which is
  `npm audit --omit=dev --audit-level=high`), and on unused files, dependencies or exports (`npm run check:unused`,
  which is knip).
- Dependabot (`.github/dependabot.yml`) opens update pull requests every Monday 09:00 IST: patch and minor npm updates
  grouped together, each major on its own, and GitHub Actions grouped. Every pull request runs the full CI. Majors
  are read (changelog) and tested one at a time before merging.
- GitHub Actions are pinned to full commit SHAs, with the version in a comment.
- Prefer fewer dependencies. Before adding one: is it well maintained, spelled exactly as its official repository
  says, free of install scripts, analytics and telemetry, and too big to write ourselves in a few lines?

## Before and after

|                                                                 | Before Part 13                                                                               | After Part 13 |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------- |
| Direct dependencies (production + dev)                          | 11 + 22 = 33                                                                                 | 11 + 21 = 32  |
| Installed packages, whole tree (`npm ls --all`)                 | 608                                                                                          | 580           |
| Installed packages, production tree (`npm ls --all --omit=dev`) | 228                                                                                          | 195           |
| `npm audit` (all)                                               | 3 high                                                                                       | 0             |
| `npm audit --omit=dev`                                          | 3 high                                                                                       | 0             |
| depcheck                                                        | 5 reported (4 false positives, 1 deprecated)                                                 | clean         |
| knip                                                            | 1 unused file, 1 unused dependency, 3 unlisted binaries, 105 unused exports, 30 unused types | clean         |

The production-tree count includes the Prisma CLI because it is an optional peer of `@prisma/client`; it is
installed with the dev tools and does not run in the web app.

## Upgraded

| Package                             | From    | To                  | Notes                                                                                                                                                                                                                                                          |
| ----------------------------------- | ------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tailwindcss, @tailwindcss/turbopack | 4.3.3   | 4.3.5               | Patch.                                                                                                                                                                                                                                                         |
| eslint                              | 10.16.0 | 10.17.0             | Minor.                                                                                                                                                                                                                                                         |
| @playwright/test, playwright-core   | 1.63.0  | 1.66.0              | Minor. `playwright-core` stays a direct dev dependency because `@axe-core/playwright` needs it as a peer; pinning it keeps axe on the same Playwright.                                                                                                         |
| @types/node                         | 22.20.7 | 26.6.12             | Major, to match Node 26 LTS. No type errors.                                                                                                                                                                                                                   |
| typescript                          | 5.9.3   | 6.0.3               | Major. TypeScript 7.0.2 (the native compiler) is out, but typescript-eslint 8.75 (used by eslint-config-next) supports only `<6.1.0` and 7.0 has no stable JavaScript API yet, so 6.0 is the newest version the lint tooling supports. No code changes needed. |
| actions/checkout                    | v5      | v7.0.1 (SHA-pinned) | v7 moves to ESM and refuses fork checkouts for `pull_request_target`/`workflow_run`; neither affects this repository.                                                                                                                                          |
| actions/setup-node                  | v5      | v7.2.0 (SHA-pinned) | Now reads the Node version from `.nvmrc`. v7 removes a dummy `NODE_AUTH_TOKEN`; this repository publishes nothing.                                                                                                                                             |
| Transitive packages                 |         |                     | Refreshed within their ranges (`npm update`).                                                                                                                                                                                                                  |
| effect (under the Prisma CLI)       | 3.20.0  | 3.22.6              | Through `overrides`; see below.                                                                                                                                                                                                                                |

Already the newest stable versions, so unchanged: next 16.5.1 (latest 16.x, released 2026-12-07, actively patched),
react / react-dom 19.3.1, @prisma/client / @prisma/adapter-pg / prisma 7.10.1, zod 4.6.7, pg 8.23.1,
@node-rs/argon2 2.2.2, otplib 13.6.0, vitest 5.1.2 and the rest.

Not upgraded: **Prisma 8**. npm's `latest` tag for the `prisma` CLI points at 8.0.0-rc.43, a release candidate, while
`@prisma/client` is still 7.10.1. We stay on 7.10.1 until 8.0.0 is final, then take it as its own major.

## Removed

| What                                                     | Why                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qrcode` 1.5.4 and `@types/qrcode`                       | Last release August 2024, and it pulled 28 packages into production (yargs and friends, for a command-line interface we never used). Replaced by `uqr` 0.1.3 (UnJS, MIT, no dependencies, released 2026-04-03), which renders the 2FA enrolment QR code as SVG on the server just as before. Checked: a TOTP `otpauth://` URI encoded by `uqr` decodes back exactly (jsQR, version 8). |
| `@secretlint/secretlint-rule-preset-recommend` 13.1.0    | Deprecated: the preset is built into secretlint 14, and the rule id in `.secretlintrc.json` still works. Checked: secretlint still reports a planted GitHub token without the package.                                                                                                                                                                                                 |
| 17 dead functions, constants and types, and 2 re-exports | Never used anywhere (knip): for example `updateSetting` (replaced by `updateSettings`), `listActiveCoverageForAdmin`, `isOperations`, `isFinalStatus`, `botCheckEnabled`, `optionalText` / `requiredText`, `plainTextOrEmpty`, `step1Schema` (the full request schema already checks the same rule), `PathLine` and five unused types.                                                 |
| `export` on 118 symbols                                  | Used only inside their own file; now module-private. No behaviour change.                                                                                                                                                                                                                                                                                                              |

Nothing was removed from scripts, config or tooling: every package depcheck or knip flagged was checked by hand.
False positives, and why they stay (also listed in `knip.jsonc` and `.depcheckrc.json`):

- `@prisma/client`: imported by the generated client in `src/generated/prisma` (gitignored, built on install).
- `tailwindcss`: loaded from CSS (`@import "tailwindcss"` in `src/app/globals.css`).
- `@tailwindcss/turbopack`: named as a loader string in `next.config.ts`.
- `@types/react-dom`: types only.
- `src/app/(public)/design-system/page.dev.tsx`: a page only in development builds (`pageExtensions`).
- `psql`, `gitleaks`: system tools, not npm packages.

## Maintenance and spelling check

Every direct dependency was checked against its registry entry: name spelled as the official repository says,
publisher repository matches, not deprecated, and recent releases.

| Package                                     | Repository                 | Latest release used | Status                                                                                                                |
| ------------------------------------------- | -------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| next, eslint-config-next                    | vercel/next.js             | 2026-12-07          | Active                                                                                                                |
| react, react-dom                            | react/react                | 2026-10-14          | Active                                                                                                                |
| @prisma/client, @prisma/adapter-pg, prisma  | prisma/orm                 | 2026-10-15          | Active                                                                                                                |
| zod                                         | colinhacks/zod             | 2026-10-12          | Active                                                                                                                |
| pg, @types/pg                               | brianc/node-postgres       | 2026-09-30          | Active                                                                                                                |
| @node-rs/argon2                             | napi-rs/node-rs            | 2026-10-06          | Active                                                                                                                |
| otplib                                      | yeojz/otplib               | 2026-10-31          | Active                                                                                                                |
| uqr                                         | unjs/uqr                   | 2026-04-03          | Maintained, small and stable                                                                                          |
| server-only                                 | React / Next.js convention | 2022-09-03          | Intentionally frozen marker package (one line); Next.js treats it specially, so it cannot be replaced by our own code |
| tailwindcss, @tailwindcss/turbopack         | tailwindlabs/tailwindcss   | 2026-11-06          | Active                                                                                                                |
| typescript                                  | microsoft/TypeScript       | 2026-04-16          | Active                                                                                                                |
| eslint                                      | eslint/eslint              | 2026-12-11          | Active                                                                                                                |
| eslint-config-prettier, prettier            | prettier                   | 2026-12             | Active                                                                                                                |
| vitest                                      | vitest-dev/vitest          | 2026-11-25          | Active                                                                                                                |
| @playwright/test, playwright-core           | microsoft/playwright       | 2026-12-10          | Active                                                                                                                |
| @axe-core/playwright                        | dequelabs/axe-core-npm     | 2026-11-24          | Active                                                                                                                |
| secretlint                                  | secretlint/secretlint      | 2026-11-22          | Active                                                                                                                |
| husky                                       | typicode/husky             | 2024-11-18          | Stable, widely used, no open advisories                                                                               |
| lint-staged                                 | lint-staged/lint-staged    | 2026-12-06          | Active                                                                                                                |
| tsx                                         | privatenumber/tsx          | 2026-09-20          | Active                                                                                                                |
| knip                                        | webpro-nl/knip             | 2026-12-09          | Active (new in Part 13, dev only)                                                                                     |
| @types/node, @types/react, @types/react-dom | DefinitelyTyped            | 2026                | Active                                                                                                                |

All 758 lockfile entries resolve from `registry.npmjs.org` with an integrity hash, except six packages bundled inside
the `@tailwindcss/oxide-wasm32-wasi` tarball (an optional WebAssembly fallback that is not installed on Linux,
macOS or Windows x64).

Small packages we could write ourselves: none left. `otplib` was considered (TOTP is short to write), but it is
security code with good tests behind it, so we keep the maintained library rather than hand-roll it.

## Analytics and tracking

No package in the tree is an analytics, tracking or error-reporting SDK (searched the full tree for analytics,
telemetry, segment, posthog, mixpanel, amplitude, sentry, datadog, gtag, opentelemetry, new relic, bugsnag,
rollbar and similar). An e2e test already checks that public pages make no third-party requests.

Two build tools have usage telemetry of their own. It never runs in the deployed app, but we switch it off:

- Next.js CLI telemetry: CI sets `NEXT_TELEMETRY_DISABLED=1`. Locally, run `npx next telemetry disable` once.
- Prisma CLI update check ("checkpoint"): CI sets `CHECKPOINT_DISABLE=1`. Set it in your shell to do the same
  locally.

## Accepted risks

- None open for production dependencies.
- `effect` (GHSA-7589-6fvf-x4pw, high, ReDoS in `Schema.TemplateLiteral`, fixed in 3.22.1): it comes only through
  the Prisma CLI's config loader (`prisma` → `@prisma/config` → `effect`), which pins 3.20.0. `npm audit fix
--force` would have downgraded Prisma to 6.12.0, so instead `package.json` `overrides` sets `effect` to 3.22.6
  (same major) under `@prisma/config` only. The Prisma CLI is a build and migration tool, never runs in the web app,
  and never decodes untrusted input. Checked after the override: `prisma validate`, `prisma generate` and
  `prisma migrate deploy` (the database tests) all work. Remove the override once Prisma ships a fixed `effect`;
  Dependabot will show it.
- 2026-12-25: GHSA-f763-mv98-7rv9 (high) in `mysql2` up to 3.24.6, which the Prisma CLI installs for MySQL. SOMATRIX uses
  PostgreSQL, so that code never runs here. `npm audit fix --force` would have installed Prisma 8, so `overrides` sets
  `mysql2` to 3.26.1 (the version Prisma 8.0.1 uses) under `prisma` only. Remove it once Prisma 7 ships a fixed version.
- The Node 26 minimum means everyone must use Node 26.15.0 or newer 26.x locally (npm refuses to install on older
  Node because of `engine-strict`).

## Commands

```bash
npm outdated                      # what is behind
npm run audit:prod                # CI gate: high/critical in production dependencies
npm audit                         # everything, including dev tools
npm run check:unused              # knip (CI gate)
npx depcheck@1.4.7                # second opinion; config in .depcheckrc.json (not in CI: depcheck is no longer updated)
npm install-scripts ls            # packages whose install scripts are not reviewed yet
```
