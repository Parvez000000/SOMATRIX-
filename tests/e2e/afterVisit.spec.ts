/**
 * Part 9: a completed visit shows a receipt (page and PDF), takes feedback
 * once and starts a follow-up request; privacy requests from the contact page
 * reach the admin inbox. Guests prove the booking with reference AND mobile.
 *
 * Test data only (the throwaway e2e database).
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test, withTestIp } from "./fixtures";
import { generate } from "otplib";
import pg from "pg";

import { hashPassword } from "../../src/lib/security/password";
import { e2eUrls } from "../../scripts/e2e/db.mjs";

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

const PASSWORD = "quiet meadow lantern 91";

/** A new ADMIN signs in and sets up 2FA. */
async function signInAsNewAdmin(page: Page) {
  const email = `e2e-admin-${randomUUID()}@example.test`;
  const hash = await hashPassword(PASSWORD, process.env.E2E_PASSWORD_PEPPER!);
  await sql(
    `INSERT INTO "User" (id, email, "passwordHash", name, role, status, "emailVerifiedAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'E2E Admin', 'ADMIN', 'ACTIVE', now(), now())`,
    [email, hash],
  );
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/login/setup-2fa");
  const secret = (await page.locator("code").first().innerText()).replace(/\s/g, "");
  await page.getByLabel("6-digit code from the app").fill(await generate({ secret }));
  await page.getByRole("button", { name: /confirm|turn on|verify/i }).click();
  await page.getByRole("link", { name: /saved my codes/ }).click();
  await page.waitForURL(/\/(admin|ops)/);
}

async function shot(page: Page, name: string) {
  const dir = process.env.SCREENSHOT_DIR;
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

async function sendGuestRequest(page: Page, mobile: string): Promise<string> {
  await page.goto("/book");
  await page.getByLabel(/Physiotherapy home visit/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Full address of the home").fill("Flat 9C, E2E Receipt Residency");
  await page.getByLabel("Pin code").fill("110017");
  await expect(page.getByLabel("Locality")).toHaveValue("E2E test locality");
  const min = await page.getByLabel("Preferred date").getAttribute("min");
  await page.getByLabel("Preferred date").fill(min!);
  await page.getByLabel(/^Morning/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your name").fill("Test Receipt Guest");
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByLabel("Myself").check();
  await page.getByLabel("60 or above").check();
  await page.getByLabel(/may contact me by phone/).check();
  await page.getByLabel(/not an emergency service/).check();
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL("**/book/received");
  return (await page.locator("main:visible").getByTestId("reference").innerText()).trim();
}

/** A verified practitioner with a registration shown to customers; the visit completed and paid. */
async function completeVisit(code: string) {
  const name = `E2E Receipt Practitioner ${randomUUID().slice(0, 6)}`;
  const [u] = await sql<{ id: string }>(
    `INSERT INTO "User" (id, email, name, role, status, "emailVerifiedAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'PRACTITIONER', 'ACTIVE', now(), now()) RETURNING id`,
    [`e2e-receipt-${randomUUID()}@example.test`, name],
  );
  const [p] = await sql<{ id: string }>(
    `INSERT INTO "PractitionerProfile" (id, "userId", "displayName", status, "identityVerifiedAt", "displayConsentAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'VERIFIED', now(), now(), now()) RETURNING id`,
    [u!.id, name],
  );
  await sql(
    `INSERT INTO "Credential" (id, "practitionerId", type, title, issuer, number, "showToCustomers", "verifiedAt", "verifiedByUserId", "documentKeys", "updatedAt")
     VALUES (gen_random_uuid(), $1, 'REGISTRATION', 'Registered physiotherapist (E2E)', 'E2E council', 'E2E-REG-7', true, now(), $2, '{}', now())`,
    [p!.id, u!.id],
  );
  const [b] = await sql<{ id: string }>(
    `UPDATE "Booking" SET status = 'COMPLETED', "assignedPractitionerId" = $2,
       "practitionerShareConsentAt" = now(), "practitionerShareConsentSource" = 'CALL',
       "arrivalWindowStart" = now() - interval '3 hours', "arrivalWindowEnd" = now() - interval '2 hours',
       "quotedFeePaise" = 120000, "customerAcceptedAt" = now(), "customerAcceptedPractitionerId" = $2,
       "confirmedAt" = now() - interval '1 day', "visitStartedAt" = now() - interval '2 hours',
       "completedAt" = now() - interval '1 hour', "visitOutcome" = 'SERVICE_PROVIDED', "updatedAt" = now()
     WHERE "referenceCode" = $1 RETURNING id`,
    [code, p!.id],
  );
  await sql(
    `INSERT INTO "VisitPayment" (id, "bookingId", "amountPaise", method, "collectedAt", "recordedByUserId")
     VALUES (gen_random_uuid(), $1, 120000, 'UPI', now() - interval '1 hour', $2)`,
    [b!.id, u!.id],
  );
  return b!.id;
}

test.describe("after the visit", () => {
  test("receipt, feedback and follow-up for a guest; privacy request from the contact page", async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const mobile = `7${String(Date.now()).slice(-9)}`;
    const reference = await sendGuestRequest(page, mobile);
    const code = reference.replace(/^SOM-/, "").replace(/-/g, "");
    const bookingId = await completeVisit(code);

    // The request was sent from this browser, so tracking shows it straight away.
    await page.goto("/track");
    const main = page.locator("main:visible");
    await expect(main.getByRole("heading", { name: "After your visit" })).toBeVisible();
    await axe(page);
    await shot(page, `track-completed-${info.project.name}`);

    // Receipt page.
    await page.getByRole("link", { name: "View and print your receipt" }).click();
    await page.waitForURL("**/track/receipt");
    const receipt = page.locator("main:visible");
    await expect(receipt).toContainText(reference);
    await expect(receipt).toContainText(/1,200 \(travel included\)/);
    await expect(receipt).toContainText(
      "Registered physiotherapist (E2E), E2E council, No. E2E-REG-7",
    );
    await expect(receipt).toContainText("NEEDS CONFIRMATION");
    await expect(receipt).not.toContainText("E2E Receipt Residency");
    await axe(page);
    await shot(page, `receipt-${info.project.name}`);

    // Server-made PDF, never cached; the same URL in another browser is not found.
    const pdf = await page.request.get("/track/receipt/pdf");
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect(pdf.headers()["cache-control"]).toContain("no-store");
    const body = await pdf.body();
    expect(body.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    expect(body.toString("latin1")).toContain(reference);
    const receiptPage = await page.request.get("/track/receipt");
    expect(receiptPage.headers()["cache-control"]).toContain("no-store");
    const stranger = await browser.newContext(withTestIp());
    const strangerPdf = await stranger.request.get("/track/receipt/pdf");
    expect(strangerPdf.status()).toBe(404);
    await stranger.close();

    // Feedback, once.
    await page.goto("/track");
    await page.getByLabel(/Very good/).check();
    await page.getByLabel(/Anything you would like to tell us/).fill("E2E: arrived on time.");
    await page.getByRole("button", { name: "Send feedback" }).click();
    // The page refreshes from the server and now shows the feedback as given.
    await expect(main).toContainText("we have your feedback for this visit");
    await page.reload();
    await expect(main).toContainText("we have your feedback for this visit");
    const [fb] = await sql<{ rating: number; commentEnc: string }>(
      `SELECT rating, "commentEnc" FROM "Feedback" WHERE "bookingId" = $1`,
      [bookingId],
    );
    expect(fb!.rating).toBe(5);
    expect(fb!.commentEnc).not.toContain("arrived");

    // Follow-up: pin code and service filled in; a guest types the address again.
    await page.getByRole("link", { name: "Request a follow-up visit" }).click();
    await page.waitForURL(`**/book?followUp=${bookingId}`);
    await expect(page.getByText(`Follow-up to your visit ${reference}`)).toBeVisible();
    await expect(page.getByLabel(/Physiotherapy home visit/)).toBeChecked();
    await axe(page);
    await shot(page, `follow-up-${info.project.name}`);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("Pin code")).toHaveValue("110017");
    await expect(page.getByLabel("Full address of the home")).toHaveValue("");

    // Privacy request from the contact page: wrong mobile is refused, the right one is sent.
    await page.goto("/contact");
    const form = page.locator("main:visible");
    await form.getByLabel("Request reference").fill(reference);
    await form.getByLabel("Mobile number used for that request").fill("9876543210");
    await form.getByLabel("Stop contacting me").check();
    await form.getByRole("button", { name: "Send request" }).click();
    await expect(
      form.getByText(/could not find a request with that reference/).first(),
    ).toBeVisible();
    await form.getByLabel("Mobile number used for that request").fill(mobile);
    await form.getByLabel("Stop contacting me").check();
    await form.getByRole("button", { name: "Send request" }).click();
    await expect(form.getByText("Request sent", { exact: true })).toBeVisible();
    await axe(page);
    const [dr] = await sql<{ type: string; status: string }>(
      `SELECT type, status FROM "DataRequest" WHERE "bookingId" = $1`,
      [bookingId],
    );
    expect(dr).toEqual({ type: "WITHDRAW_CONTACT", status: "OPEN" });

    // The request and the feedback reach the admin pages.
    const adminCtx = await browser.newContext(
      withTestIp({ viewport: page.viewportSize() ?? undefined }),
    );
    const a = await adminCtx.newPage();
    await signInAsNewAdmin(a);
    await a.goto("/admin/data-requests");
    const item = a.locator("li", { hasText: reference });
    await expect(item.first()).toContainText("Stop contacting them");
    await axe(a);
    await shot(a, `admin-data-requests-${info.project.name}`);
    await item.first().getByRole("button", { name: "Stop contacting them" }).click();
    await expect(item.first()).toContainText("Completed");
    const [consent] = await sql<{ withdrawn: boolean }>(
      `SELECT "withdrawnAt" IS NOT NULL AS withdrawn FROM "ConsentRecord" WHERE "bookingId" = $1 AND type = 'CONTACT'`,
      [bookingId],
    );
    expect(consent!.withdrawn).toBe(true);
    await a.goto("/admin/feedback");
    await expect(a.locator("main")).toContainText("E2E: arrived on time.");
    await axe(a);
    await shot(a, `admin-feedback-${info.project.name}`);
    await adminCtx.close();
  });
});
