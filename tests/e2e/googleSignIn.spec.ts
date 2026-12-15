/**
 * Sign in with Google (customers only), against the local Google stand-in
 * (scripts/e2e/google-stub.mjs): a first sign-in that finishes sign-up, a
 * returning sign-in, cancelling, a staff email, an unverified email, and a
 * forged return link (login CSRF) that must do nothing.
 *
 * Test data only (the throwaway e2e database).
 */
import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import pg from "pg";

import { e2eUrls } from "../../scripts/e2e/db.mjs";
import { expect, type Page, test } from "./fixtures";

const admin =
  process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";

async function sql<T = unknown>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: e2eUrls(admin).migrator });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

/** From the sign-in page through the stand-in's "choose an account" page. */
async function continueWithGoogle(page: Page, email: string, choice = "Continue") {
  await page.goto("/login");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL("http://127.0.0.1:3102/authorize**");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: choice }).click();
}

test("a new customer signs up with Google, then signs straight in next time", async ({
  page,
  context,
}) => {
  const email = `e2e-google-${randomUUID()}@example.test`;
  await continueWithGoogle(page, email);
  await page.waitForURL("**/signup/google");
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("Asha Verma");
  // Next.js can stream the <title> after the page content: wait for it before axe.
  await expect(page).toHaveTitle(/Finish creating your account/);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations).toEqual([]);

  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/account");

  const [user] = await sql<{ role: string; passwordHash: string | null }>(
    `SELECT role, "passwordHash" FROM "User" WHERE email = $1`,
    [email],
  );
  expect(user).toEqual({ role: "CUSTOMER", passwordHash: null });

  await context.clearCookies();
  await continueWithGoogle(page, email);
  await page.waitForURL("**/account");
});

test("cancelling on Google's page comes back to sign in with a message", async ({ page }) => {
  await continueWithGoogle(page, `e2e-cancel-${randomUUID()}@example.test`, "Cancel");
  await page.waitForURL("**/login?google=cancelled");
  await expect(page.getByRole("alert").filter({ hasText: "Problem:" })).toContainText(
    "Google sign-in was cancelled",
  );
});

test("a staff email cannot sign in with Google", async ({ page }) => {
  const email = `e2e-staff-${randomUUID()}@example.test`;
  await sql(
    `INSERT INTO "User" (id, email, name, role, status, "updatedAt")
     VALUES (gen_random_uuid(), $1, 'Test Practitioner', 'PRACTITIONER', 'ACTIVE', now())`,
    [email],
  );
  await continueWithGoogle(page, email);
  await page.waitForURL("**/login?google=staff");
  await expect(page.getByRole("alert").filter({ hasText: "Problem:" })).toContainText(
    "Staff accounts sign in",
  );
  const rows = await sql(
    `SELECT 1 FROM "OAuthIdentity" o JOIN "User" u ON u.id = o."userId" WHERE u.email = $1`,
    [email],
  );
  expect(rows).toHaveLength(0);
});

test("an email Google has not verified is refused", async ({ page }) => {
  await continueWithGoogle(page, `unverified-${randomUUID()}@example.test`);
  await page.waitForURL("**/login?google=unverified");
  await expect(page.getByRole("alert").filter({ hasText: "Problem:" })).toContainText(
    "has not confirmed this email",
  );
});

test("a return link without this browser's sign-in does nothing (login CSRF)", async ({ page }) => {
  await page.goto("/login/google?code=attacker-code&state=attacker-state");
  await page.waitForURL("**/login?google=expired");
  await expect(page.getByRole("alert").filter({ hasText: "Problem:" })).toContainText(
    "took too long",
  );
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name === "__Host-somatrix_session")).toBeUndefined();
});
