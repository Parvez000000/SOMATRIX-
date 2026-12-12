/**
 * Part 8: the assigned practitioner opens a confirmed visit, sees the
 * customer's details inside the visibility window, starts the visit and
 * completes it with a payment record. Another practitioner gets a 404 for the
 * same visit.
 *
 * Test data only (the throwaway e2e database).
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test, withTestIp } from "./fixtures";
import pg from "pg";

import { hashPassword } from "../../src/lib/security/password";
import { e2eUrls } from "../../scripts/e2e/db.mjs";

const admin =
  process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";
const PASSWORD = "quiet harbour lantern 77";

async function sql<T = unknown>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: e2eUrls(admin).migrator });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

/** A verified practitioner who can sign in, approved for physiotherapy in 110017. */
async function makePractitioner(): Promise<{ email: string; profileId: string }> {
  const email = `e2e-prac-${randomUUID()}@example.test`;
  const name = `E2E Practitioner ${randomUUID().slice(0, 6)}`;
  const hash = await hashPassword(PASSWORD, process.env.E2E_PASSWORD_PEPPER!);
  const [u] = await sql<{ id: string }>(
    `INSERT INTO "User" (id, email, "passwordHash", name, role, status, "emailVerifiedAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, 'PRACTITIONER', 'ACTIVE', now(), now()) RETURNING id`,
    [email, hash, name],
  );
  const [p] = await sql<{ id: string }>(
    `INSERT INTO "PractitionerProfile" (id, "userId", "displayName", status, "identityVerifiedAt", "displayConsentAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'VERIFIED', now(), now(), now()) RETURNING id`,
    [u!.id, name],
  );
  await sql(
    `INSERT INTO "ServiceApproval" (id, "practitionerId", "serviceId", "approvedByUserId")
     SELECT gen_random_uuid(), $1, s.id, $2 FROM "Service" s WHERE s.slug = 'physiotherapy-home-visit'`,
    [p!.id, u!.id],
  );
  return { email, profileId: p!.id };
}

async function sendGuestRequest(page: Page, mobile: string): Promise<string> {
  await page.goto("/book");
  await page.getByLabel(/Physiotherapy home visit/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Full address of the home").fill("Flat 4B, E2E Visit Residency");
  await page.getByLabel("Pin code").fill("110017");
  await expect(page.getByLabel("Locality")).toHaveValue("E2E test locality");
  const min = await page.getByLabel("Preferred date").getAttribute("min");
  await page.getByLabel("Preferred date").fill(min!);
  await page.getByLabel(/^Morning/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your name").fill("Test Visit Guest");
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByLabel("Myself").check();
  await page.getByLabel("60 or above").check();
  await page.getByLabel(/may contact me by phone/).check();
  await page.getByLabel(/not an emergency service/).check();
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL("**/book/received");
  return (await page.locator("main:visible").getByTestId("reference").innerText()).trim();
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/practitioner");
}

/** Set SCREENSHOT_DIR to save full-page screenshots. */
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

test.describe("practitioner portal", () => {
  test("the assigned practitioner starts and completes a confirmed visit", async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const mobile = `7${String(Date.now()).slice(-9)}`;
    const reference = await sendGuestRequest(page, mobile);
    const code = reference.replace(/^SOM-/, "").replace(/-/g, "");
    const mine = await makePractitioner();
    const other = await makePractitioner();

    // Operations confirmed it (Part 7 covers those steps): window starts in 20 minutes.
    const [b] = await sql<{ id: string }>(
      `UPDATE "Booking" SET status = 'CONFIRMED', "assignedPractitionerId" = $2,
         "practitionerShareConsentAt" = now(), "practitionerShareConsentSource" = 'CALL',
         "arrivalWindowStart" = now() + interval '20 minutes', "arrivalWindowEnd" = now() + interval '80 minutes',
         "quotedFeePaise" = 120000, "customerAcceptedAt" = now(), "customerAcceptedPractitionerId" = $2,
         "confirmedAt" = now(), "updatedAt" = now()
       WHERE "referenceCode" = $1 RETURNING id`,
      [code, mine.profileId],
    );

    const ctx = await browser.newContext(
      withTestIp({ viewport: page.viewportSize() ?? undefined }),
    );
    const p = await ctx.newPage();
    await signIn(p, mine.email);
    const list = p.locator("main:visible");
    await expect(list).toContainText("Customer details can be opened now.");
    await expect(list).not.toContainText("E2E Visit Residency");
    await axe(p);
    await shot(p, `practitioner-visits-${info.project.name}`);

    await list.getByRole("link", { name: "Physiotherapy home visit" }).first().click();
    await p.waitForURL(`**/practitioner/visits/${b!.id}`);
    const main = p.locator("main:visible");
    await expect(main).toContainText("Flat 4B, E2E Visit Residency");
    await expect(p.getByRole("link", { name: /^Call \+91/ })).toHaveAttribute(
      "href",
      `tel:+91${mobile}`,
    );
    const maps = p.getByRole("link", { name: /Open in maps/ });
    await expect(maps).toHaveAttribute("target", "_blank");
    await expect(maps).toHaveAttribute("rel", "noopener noreferrer");
    expect(await maps.getAttribute("href")).toMatch(/^https:\/\/www\.google\.com\/maps\/search\//);
    await expect(main).toContainText("1,200 after the visit");
    await axe(p);
    await shot(p, `practitioner-visit-confirmed-${info.project.name}`);

    // Start: the suitability tick is required.
    await p.getByRole("button", { name: "Start visit" }).click();
    await expect(main).toContainText(/Tick the box/);
    await p.getByLabel(/I have checked that the requested service is suitable/).check();
    await p.getByRole("button", { name: "Start visit" }).click();
    await expect(main).toContainText("Visit in progress");

    // Complete with a payment record.
    await p.getByLabel("What happened?").selectOption("SERVICE_PROVIDED");
    await p.getByLabel(/Service you provided/).selectOption({ label: "Physiotherapy home visit" });
    await p.getByLabel("Did the customer pay you?").selectOption("yes");
    await p.getByLabel("Amount received (rupees)").fill("1200");
    await p.getByLabel("How they paid").selectOption("UPI");
    await p.getByLabel(/Payment reference/).fill("E2E UPI 1");
    await axe(p);
    await shot(p, `practitioner-visit-in-progress-${info.project.name}`);
    await p.getByRole("button", { name: "Complete visit" }).click();
    await expect(main).toContainText("Visit record");
    await expect(main).toContainText(/Rs\.?\s*1,200 by UPI|₹\s*1,200 by UPI/);
    await expect(main).toContainText("Completed");
    await shot(p, `practitioner-visit-completed-${info.project.name}`);

    const [row] = await sql<{ status: string; amountPaise: number; method: string }>(
      `SELECT b.status, v."amountPaise", v.method FROM "Booking" b JOIN "VisitPayment" v ON v."bookingId" = b.id WHERE b.id = $1`,
      [b!.id],
    );
    expect(row).toEqual({ status: "COMPLETED", amountPaise: 120000, method: "UPI" });

    // Another practitioner gets a 404 for the same visit.
    const ctx2 = await browser.newContext(withTestIp());
    const q = await ctx2.newPage();
    await signIn(q, other.email);
    // The page streams, so the HTTP status is sent before notFound(); the not-found page is shown.
    await q.goto(`/practitioner/visits/${b!.id}`);
    await expect(q.getByRole("heading", { name: "We could not find that page" })).toBeVisible();
    await expect(q.locator("body")).not.toContainText("E2E Visit Residency");
    await ctx.close();
    await ctx2.close();
  });
});
