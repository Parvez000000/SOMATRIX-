/**
 * End-to-end tests (tests/e2e): accessibility (axe), copy rules and the
 * public pages, against a production build. Run with `npm run test:e2e`
 * (needs TEST_ADMIN_DATABASE_URL, like the database tests).
 */
import { randomBytes } from "node:crypto";

import { defineConfig, devices } from "@playwright/test";

import { e2eUrls } from "./scripts/e2e/db.mjs";

const PORT = 3100;

// One pepper per run, shared with the test workers (they inherit this
// environment), so tests/e2e/operations.spec.ts can create a staff account.
process.env.E2E_PASSWORD_PEPPER ??= randomBytes(32).toString("base64");
// Part 12: a fresh Turnstile stand-in secret per run (never a value committed
// in the repository, which npm run check:bundle refuses).
process.env.E2E_TURNSTILE_SECRET ??= randomBytes(24).toString("hex");
// Sign in with Google, against a local stand-in (scripts/e2e/google-stub.mjs).
const GOOGLE_CLIENT_ID = "e2e-test-client.apps.googleusercontent.com";
process.env.E2E_GOOGLE_SECRET ??= randomBytes(24).toString("hex");
const baseURL = `http://localhost:${PORT}`;
const admin =
  process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL,
    trace: "off",
    // Optional: point at an already-installed Chromium when `npx playwright install`
    // cannot download one (for example a sandbox without access to the browser CDN).
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined },
  },
  projects: [
    {
      name: "phone-375",
      use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, isMobile: false },
    },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
  ],
  webServer: [
    {
      // Part 11: stand-in for Turnstile's siteverify API (tests/e2e/fixtures.ts).
      command: "node scripts/e2e/turnstile-stub.mjs",
      env: { TURNSTILE_STUB_SECRET: process.env.E2E_TURNSTILE_SECRET },
      url: "http://127.0.0.1:3101/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "node scripts/e2e/google-stub.mjs",
      env: {
        GOOGLE_STUB_CLIENT_ID: GOOGLE_CLIENT_ID,
        GOOGLE_STUB_CLIENT_SECRET: process.env.E2E_GOOGLE_SECRET,
      },
      url: "http://127.0.0.1:3102/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npm run build && npx next start -p ${PORT}`,
      url: `${baseURL}/robots.txt`,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      stdout: "pipe",
      env: {
        APP_ENV: "development",
        APP_URL: baseURL,
        DATABASE_URL: e2eUrls(admin).app,
        SESSION_SECRET: randomBytes(32).toString("base64"),
        FIELD_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        FIELD_ENCRYPTION_KEY_ID: "e2e",
        PASSWORD_PEPPER: process.env.E2E_PASSWORD_PEPPER,
        NEXT_TELEMETRY_DISABLED: "1",
        // Part 12: the build runs check:launch-content, which development
        // builds may bypass only with this flag (real content is not in yet).
        ALLOW_PLACEHOLDER_CONTENT: "true",
        // Part 11: each test sends its own X-Forwarded-For (tests/e2e/fixtures.ts).
        TRUSTED_IP_HEADER: "x-forwarded-for",
        // Turnstile on, checked against the local stand-in. The site key is
        // Cloudflare's documented always-pass test key (public by design).
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
        TURNSTILE_SECRET_KEY: process.env.E2E_TURNSTILE_SECRET,
        TURNSTILE_VERIFY_URL: "http://127.0.0.1:3101/siteverify",
        GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: process.env.E2E_GOOGLE_SECRET,
        GOOGLE_OAUTH_TEST_URL: "http://127.0.0.1:3102",
        // The floating WhatsApp button (tests/e2e/whatsappButton.spec.ts).
        NEXT_PUBLIC_WHATSAPP_NUMBER: "+91 92896 14869",
      },
    },
  ],
});
