/**
 * Part 7: a representative takes a guest's request from Request received to
 * Confirmed through the operations panel, and the customer's tracking page
 * then shows the confirmed details. Also checks that /admin is hidden from
 * a representative and that staff pages are not cached or indexed.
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

function tomorrowIst(): string {
  const d = new Date(Date.now() + 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}

async function makeRepresentative(): Promise<string> {
  const email = `e2e-rep-${randomUUID()}@example.test`;
  const hash = await hashPassword(PASSWORD, process.env.E2E_PASSWORD_PEPPER!);
  await sql(
    `INSERT INTO "User" (id, email, "passwordHash", name, role, status, "emailVerifiedAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'E2E Representative', 'REPRESENTATIVE', 'ACTIVE', now(), now())`,
    [email, hash],
  );
  return email;
}

async function makePractitioner(): Promise<string> {
  const name = `E2E Practitioner ${randomUUID().slice(0, 6)}`;
  const [u] = await sql<{ id: string }>(
    `INSERT INTO "User" (id, email, name, role, status, "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'PRACTITIONER', 'ACTIVE', now()) RETURNING id`,
    [`e2e-p-${randomUUID()}@example.test`, name],
  );
  const [p] = await sql<{ id: string }>(
    `INSERT INTO "PractitionerProfile" (id, "userId", "displayName", status, "identityVerifiedAt", "displayConsentAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'VERIFIED', now(), now(), now()) RETURNING id`,
    [u!.id, name],
  );
  await sql(
    `INSERT INTO "PractitionerCoverage" (id, "practitionerId", "pinCode") VALUES (gen_random_uuid(), $1, '110017')`,
    [p!.id],
  );
  await sql(
    `INSERT INTO "ServiceApproval" (id, "practitionerId", "serviceId", "approvedByUserId")
     SELECT gen_random_uuid(), $1, s.id, $2 FROM "Service" s WHERE s.slug = 'physiotherapy-home-visit'`,
    [p!.id, u!.id],
  );
  return name;
}

async function signInWithNewTwoFactor(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/login/setup-2fa");
  const secret = (await page.locator("code").first().innerText()).replace(/\s/g, "");
  await page.getByLabel("6-digit code from the app").fill(await generate({ secret }));
  await page.getByRole("button", { name: /confirm|turn on|verify/i }).click();
  await page.getByRole("link", { name: /saved my codes/ }).click();
  await page.waitForURL("**/ops");
}

async function sendGuestRequest(page: Page, mobile: string): Promise<string> {
  await page.goto("/book");
  await page.getByLabel(/Physiotherapy home visit/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Full address of the home").fill("Flat 9C, E2E Ops Apartments");
  await page.getByLabel("Pin code").fill("110017");
  await expect(page.getByLabel("Locality")).toHaveValue("E2E test locality");
  const min = await page.getByLabel("Preferred date").getAttribute("min");
  await page.getByLabel("Preferred date").fill(min!);
  await page.getByLabel(/^Morning/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your name").fill("Test Ops Guest");
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByLabel("Myself").check();
  await page.getByLabel("60 or above").check();
  await page.getByLabel(/may contact me by phone/).check();
  await page.getByLabel(/not an emergency service/).check();
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL("**/book/received");
  return (await page.locator("main:visible").getByTestId("reference").innerText()).trim();
}

/** Set SCREENSHOT_DIR to save full-page screenshots of the panel. */
async function shot(page: Page, name: string) {
  const dir = process.env.SCREENSHOT_DIR;
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}

type Scope = ReturnType<Page["locator"]>;

/** Opens a step in the "Next steps" panel, fills it, submits it and waits for its effect. */
async function step(
  page: Page,
  summary: string,
  opts: { fill?: (scope: Scope) => Promise<void>; submit?: string; expect: string | RegExp },
) {
  const block = page.locator("main:visible details", {
    has: page.locator("summary", { hasText: summary }),
  });
  // Only this step's own summary (a step can hold a nested <details>, such as the ineligible list).
  if ((await block.getAttribute("open")) === null) await block.locator(":scope > summary").click();
  if (opts.fill) await opts.fill(block);
  await block
    .getByRole("button", { name: opts.submit ?? summary })
    .first()
    .click();
  await expect(page.locator("main:visible")).toContainText(opts.expect);
}

test.describe("operations panel", () => {
  test("a representative takes a request from Request received to Confirmed", async ({
    page,
    browser,
  }, info) => {
    test.skip(info.project.name !== "desktop", "one panel flow is enough");
    test.setTimeout(120_000);
    const mobile = `8${String(Date.now()).slice(-9)}`;
    const reference = await sendGuestRequest(page, mobile);
    const practitionerName = await makePractitioner();
    const repEmail = await makeRepresentative();

    const staff = await browser.newContext(withTestIp());
    const ops = await staff.newPage();
    await signInWithNewTwoFactor(ops, repEmail);

    // Safety headers and the hidden admin area.
    const res = await ops.goto("/ops");
    expect(res?.headers()["cache-control"]).toContain("no-store");
    expect(res?.headers()["x-robots-tag"]).toContain("noindex");
    const adminRes = await ops.goto("/admin");
    expect(adminRes?.status()).toBe(404);
    const settingsRes = await ops.goto("/admin/settings");
    expect(settingsRes?.status()).toBe(404);

    await ops.goto("/ops");
    await expect(ops.getByRole("link", { name: reference })).toBeVisible();
    await shot(ops, "ops-queue-desktop");
    await ops.getByRole("link", { name: reference }).click();
    await expect(ops.getByRole("heading", { name: `Request ${reference}` })).toBeVisible();
    // The address and mobile are hidden until asked for, and the URL holds only the id.
    await expect(ops.locator("main:visible")).not.toContainText("E2E Ops Apartments");
    expect(ops.url()).not.toContain(mobile);
    await ops.getByRole("button", { name: "Show mobile number" }).click();
    await expect(ops.getByRole("link", { name: /^Call \+91/ })).toHaveAttribute(
      "href",
      `tel:+91${mobile}`,
    );
    await ops.getByRole("button", { name: "Show address" }).click();
    await expect(ops.locator("main:visible")).toContainText("Flat 9C, E2E Ops Apartments");

    const results = await new AxeBuilder({ page: ops })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);

    await shot(ops, "ops-request-new-desktop");
    await step(ops, "Claim request", { expect: "Status: Awaiting customer call" });
    await step(ops, "Log a communication", {
      fill: (b) =>
        b.getByLabel("What was said").fill("Called, customer agreed to tomorrow morning"),
      submit: "Save to the communication log",
      expect: "Called, customer agreed to tomorrow morning",
    });
    await step(ops, "Record sharing consent", {
      fill: (b) => b.getByLabel(/Customer agreed to share/).check(),
      submit: "Record consent",
      expect: "Given on a call",
    });
    await step(ops, "Set the quoted fee", {
      fill: (b) => b.getByLabel("Quoted fee in rupees").fill("1200"),
      submit: "Save fee",
      expect: /1,200 \(travel included\)/,
    });
    await step(ops, "Mark availability checked", { expect: "Status: Availability checked" });
    await step(ops, "Assign a practitioner", {
      fill: async (b) => {
        const value = await b
          .locator("option", { hasText: practitionerName })
          .getAttribute("value");
        await b.getByLabel("Practitioner", { exact: true }).selectOption(value!);
        await b.getByLabel("Visit date").fill(tomorrowIst());
        await b.getByLabel("Arrival window starts").fill("10:00");
        await b.getByLabel("Arrival window ends").fill("11:00");
        await b.getByLabel(/agreed this time with them by phone/).check();
      },
      submit: "Assign practitioner",
      expect: "Status: Practitioner assigned",
    });
    await step(ops, "Record customer acceptance", {
      fill: (b) => b.getByLabel(/customer accepted this practitioner/).check(),
      submit: "Record acceptance",
      expect: /Customer acceptance\s*Recorded/,
    });
    await step(ops, "Confirm the visit", { submit: "Confirm visit", expect: "Status: Confirmed" });
    await shot(ops, "ops-request-confirmed-desktop");
    await expect(ops.getByLabel("Confirmed visit details")).toContainText(practitionerName);

    // The customer's tracking page now shows the confirmed details.
    await page.goto("/track");
    await expect(page.locator("main:visible")).toContainText("Confirmed");
    await expect(page.locator("main:visible")).toContainText(practitionerName);
    await expect(page.locator("main:visible")).toContainText("1,200");
    await shot(page, "track-confirmed-desktop");
    await staff.close();
  });
});
