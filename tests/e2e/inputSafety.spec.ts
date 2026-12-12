/**
 * Part 10: the attack-string corpus through the real app.
 *
 * A guest sends a request with attack strings in every free-text field the
 * form has (names refuse them outright). Then hostile values are also planted
 * straight in the database (a practitioner name, credential, payment note and
 * the customer's name), as if they had been saved before Part 10, to prove the
 * OUTPUT side is safe whatever is stored. Every page where the values appear
 * is opened and checked: nothing runs (no dialog, no flag set by an injected
 * handler), no injected element or handler exists in the DOM, and the text is
 * shown literally. The receipt PDF and the reconciliation CSV are checked too.
 *
 * Test data only (the throwaway e2e database).
 */
import { randomUUID } from "node:crypto";

import { expect, type Page, test, withTestIp } from "./fixtures";
import { generate } from "otplib";
import pg from "pg";

import { hashPassword } from "../../src/lib/security/password";
import { e2eUrls } from "../../scripts/e2e/db.mjs";

const admin =
  process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";
const PASSWORD = "quiet orchard lantern 42";

async function sql<T = unknown>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: e2eUrls(admin).migrator });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

// What each free-text field of the form receives (within its limit).
const FORM = {
  address: 'Flat 1 <script>window.__xss="address"</script> "><img src=x onerror=window.__xss=1>',
  landmark: '{{7*7}} ${7*7} =HYPERLINK("https://example.com","x")',
  access: "&#34;&gt;&lt;img src=x onerror=alert(1)&gt; javascript:alert(1) safe\u202etxt",
  concern: '<svg onload=window.__xss=2>\n\'; DROP TABLE "Booking"; --\nzero\u200bwidth <%= 7*7 %>',
  condition: "@SUM(A1:A2) -2+3 \t=cmd|' /C calc'!A0",
  accessibility: "<iframe src=javascript:window.__xss=3></iframe> #{7*7}",
  feedback: '<img src=x onerror=window.__xss=4> =HYPERLINK("https://example.com","fb")',
};

// Planted straight in the database (bypassing input validation).
const STORED = {
  contactName: '"><img src=x onerror=window.__xss=5> Asha',
  practitioner: "<img src=x onerror=window.__xss=6> Dr Evil",
  credTitle: '=HYPERLINK("https://example.com","cred")',
  credIssuer: "<script>window.__xss=7</script> Council",
  credNumber: "{{constructor.constructor('window.__xss=8')()}}",
  paymentNote: '=HYPERLINK("https://example.com","pay")',
};

/** Fails the test if anything injected ran or exists in the DOM. */
async function assertInert(page: Page, where: string) {
  const state = await page.evaluate(() => ({
    flag: (window as unknown as { __xss?: unknown }).__xss ?? null,
    // React itself puts a fixed "javascript:throw new Error('React form ...')"
    // placeholder on forms that use a server action; that one is not user data.
    jsLinks: [...document.querySelectorAll("a[href], area[href], form[action], [formaction]")]
      .map(
        (el) =>
          el.getAttribute("href") ??
          el.getAttribute("action") ??
          el.getAttribute("formaction") ??
          "",
      )
      .filter((v) => /^\s*(javascript|data|vbscript):/i.test(v))
      .filter(
        (v) => !v.startsWith("javascript:throw new Error('A React form was unexpectedly submitted"),
      ).length,
  }));
  expect(state.flag, `${where}: injected code ran`).toBeNull();
  expect(state.jsLinks, `${where}: script URL in a link`).toBe(0);
  const handlers = await page
    .locator('img[src="x"], svg[onload], iframe[src^="javascript"], [onerror], [onmouseover]')
    .count();
  expect(handlers, `${where}: injected element`).toBe(0);
}

function trap(page: Page) {
  page.on("dialog", async (d) => {
    await d.dismiss();
    throw new Error(`A dialog opened (${d.type()}): injected code ran`);
  });
}

async function sendHostileRequest(page: Page, mobile: string): Promise<string> {
  await page.goto("/book");
  await page.getByLabel(/Physiotherapy home visit/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Full address of the home").fill(FORM.address);
  await page.getByLabel("Pin code").fill("110017");
  await expect(page.getByLabel("Locality")).toHaveValue("E2E test locality");
  await page.getByLabel("Landmark").fill(FORM.landmark);
  await page.getByLabel("How to reach the door").fill(FORM.access);
  const min = await page.getByLabel("Preferred date").getAttribute("min");
  await page.getByLabel("Preferred date").fill(min!);
  await page.getByLabel(/^Morning/).check();
  await page.getByRole("button", { name: "Continue" }).click();

  // A name with markup is refused with a plain message.
  await page.getByLabel("Your name").fill("<script>alert(1)</script>");
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByLabel("Myself").check();
  await page.getByLabel("60 or above").check();
  await page.getByLabel("Short description").fill(FORM.concern);
  await page.getByLabel("Relevant existing condition or injury").fill(FORM.condition);
  await page.getByLabel("Accessibility needs").fill(FORM.accessibility);
  await page.getByLabel(/may contact me by phone/).check();
  await page.getByLabel(/not an emergency service/).check();
  await page.getByLabel(/shared with the practitioner/).check();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.locator("main:visible")).toContainText(
    "Please use letters, spaces, full stops, apostrophes or hyphens only.",
  );
  await assertInert(page, "booking form error");

  await page.getByLabel("Your name").fill("Asha Verma");
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL("**/book/received");
  await assertInert(page, "request received");
  return (await page.locator("main:visible").getByTestId("reference").innerText()).trim();
}

/** Plants hostile stored values and completes the visit with a payment. */
async function plantAndComplete(code: string) {
  const email = `e2e-xss-p-${randomUUID()}@example.test`;
  const hash = await hashPassword(PASSWORD, process.env.E2E_PASSWORD_PEPPER!);
  const [u] = await sql<{ id: string }>(
    `INSERT INTO "User" (id, email, "passwordHash", name, role, status, "emailVerifiedAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, 'PRACTITIONER', 'ACTIVE', now(), now()) RETURNING id`,
    [email, hash, STORED.practitioner],
  );
  const [p] = await sql<{ id: string }>(
    `INSERT INTO "PractitionerProfile" (id, "userId", "displayName", status, "identityVerifiedAt", "displayConsentAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, 'VERIFIED', now(), now(), now()) RETURNING id`,
    [u!.id, STORED.practitioner],
  );
  await sql(
    `INSERT INTO "Credential" (id, "practitionerId", type, title, issuer, number, "showToCustomers", "verifiedAt", "verifiedByUserId", "documentKeys", "updatedAt")
     VALUES (gen_random_uuid(), $1, 'REGISTRATION', $3, $4, $5, true, now(), $2, '{}', now())`,
    [p!.id, u!.id, STORED.credTitle, STORED.credIssuer, STORED.credNumber],
  );
  const [b] = await sql<{ id: string }>(
    `UPDATE "Booking" SET status = 'COMPLETED', "assignedPractitionerId" = $2, "contactName" = $3,
       "practitionerShareConsentAt" = now(), "practitionerShareConsentSource" = 'CALL',
       "arrivalWindowStart" = now() - interval '3 hours', "arrivalWindowEnd" = now() - interval '2 hours',
       "quotedFeePaise" = 120000, "customerAcceptedAt" = now(), "customerAcceptedPractitionerId" = $2,
       "confirmedAt" = now() - interval '1 day', "visitStartedAt" = now() - interval '2 hours',
       "completedAt" = now() - interval '1 hour', "visitOutcome" = 'SERVICE_PROVIDED', "updatedAt" = now()
     WHERE "referenceCode" = $1 RETURNING id`,
    [code, p!.id, STORED.contactName],
  );
  await sql(
    `INSERT INTO "VisitPayment" (id, "bookingId", "amountPaise", method, "collectedAt", "recordedByUserId", note)
     VALUES (gen_random_uuid(), $1, 120000, 'UPI', now() - interval '1 hour', $2, $3)`,
    [b!.id, u!.id, STORED.paymentNote],
  );
  return { bookingId: b!.id, practitionerEmail: email };
}

async function signInAsNewAdmin(page: Page) {
  const email = `e2e-xss-admin-${randomUUID()}@example.test`;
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
  // The QR code is an image with a data URL, never inline markup.
  await expect(page.locator('img[alt="QR code for your authenticator app"]')).toHaveAttribute(
    "src",
    /^data:image\/svg\+xml;base64,/,
  );
  const secret = (await page.locator("code").first().innerText()).replace(/\s/g, "");
  await page.getByLabel("6-digit code from the app").fill(await generate({ secret }));
  await page.getByRole("button", { name: /confirm|turn on|verify/i }).click();
  await page.getByRole("link", { name: /saved my codes/ }).click();
  await page.waitForURL(/\/(admin|ops)/);
}

test.describe("input safety: attack corpus", () => {
  test("hostile text is refused or shown as inert text on every page", async ({
    page,
    browser,
  }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough");
    test.setTimeout(180_000);
    trap(page);
    const mobile = `6${String(Date.now()).slice(-9)}`;
    const reference = await sendHostileRequest(page, mobile);
    const code = reference.replace(/^SOM-/, "").replace(/-/g, "");

    // Health and address text is encrypted at rest: no column holds it in the clear.
    const [row] = await sql<{ t: string }>(
      `SELECT row_to_json(b)::text AS t FROM "Booking" b WHERE "referenceCode" = $1`,
      [code],
    );
    expect(row!.t).not.toContain("DROP TABLE");
    expect(row!.t).not.toContain("onerror");

    // Tracking while the request is open.
    await page.goto("/track");
    await expect(page.locator("main:visible")).toContainText(reference);
    await assertInert(page, "tracking (open)");

    const { bookingId, practitionerEmail } = await plantAndComplete(code);

    // Tracking, receipt and feedback after the visit.
    await page.goto("/track");
    const main = page.locator("main:visible");
    await expect(main).toContainText("Dr Evil");
    await expect(main).toContainText("<img src=x onerror=window.__xss=6> Dr Evil");
    await assertInert(page, "tracking (completed)");
    await page.getByLabel(/Very good/).check();
    await page.getByLabel(/Anything you would like to tell us/).fill(FORM.feedback);
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(main).toContainText("we have your feedback for this visit");
    await assertInert(page, "tracking (feedback sent)");

    await page.goto("/track/receipt");
    const receipt = page.locator("main:visible");
    await expect(receipt).toContainText(STORED.credTitle);
    await expect(receipt).toContainText("<script>window.__xss=7</script> Council");
    await assertInert(page, "receipt");

    const pdf = (await (await page.request.get("/track/receipt/pdf")).body()).toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("HYPERLINK");
    expect(pdf).not.toMatch(/\/JavaScript|\/JS\b|\/OpenAction|\/Launch|\/URI/);
    // Every text operator is one balanced PDF string of printable characters.
    const ops = [...pdf.matchAll(/\((?:\\.|[^\\()])*\) Tj/g)];
    expect(ops.length).toBe((pdf.match(/ Tj ET/g) ?? []).length);

    // Contact form: markup in the name is refused; in the message it is kept as text.
    const contactName = `Corpus ${randomUUID().slice(0, 8).replace(/[0-9]/g, "x")}`;
    await page.goto("/contact");
    const contact = page.locator("main:visible");
    await contact.getByLabel("Your name").fill('"><img src=x onerror=alert(1)>');
    await contact.getByRole("textbox", { name: /^Mobile number \(optional\)/ }).fill("9876543210");
    await contact.getByLabel("Your message").fill(FORM.concern);
    await contact.getByRole("button", { name: "Send message" }).click();
    await expect(contact).toContainText("Please use letters, spaces");
    await contact.getByLabel("Your name").fill(contactName);
    await contact.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Message sent")).toBeVisible();
    await assertInert(page, "contact form");

    // Staff views.
    const adminCtx = await browser.newContext(withTestIp());
    const a = await adminCtx.newPage();
    trap(a);
    await signInAsNewAdmin(a);

    await a.goto("/ops?status=COMPLETED");
    await expect(a.getByRole("link", { name: reference })).toBeVisible();
    await assertInert(a, "ops queue");
    // A hostile filter value is echoed back only as an inert field value.
    await a.goto(`/ops?area=${encodeURIComponent('"><img src=x onerror=window.__xss=9>')}`);
    await assertInert(a, "ops queue (hostile filter)");

    await a.goto(`/ops/requests/${bookingId}`);
    const detail = a.locator("main:visible");
    await expect(detail).toContainText(STORED.contactName);
    await a.getByRole("button", { name: "Show address" }).click();
    await expect(detail).toContainText('<script>window.__xss="address"</script>');
    await assertInert(a, "booking detail");
    // Message helper: plain text in a textarea; the greeting holds name letters only.
    const messages = await a
      .locator("main:visible textarea")
      .evaluateAll((els) =>
        els.filter((e) => e.hasAttribute("readonly")).map((e) => (e as HTMLTextAreaElement).value),
      );
    expect(messages.length).toBeGreaterThan(0);
    for (const m of messages) {
      expect(m.split("\n")[0]).toMatch(/^Hello( [\p{L}\p{M}.'\u2019-]+)?,$/u);
      expect(m).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u202e\u200b]/);
    }

    await a.goto("/admin/messages");
    await a.getByRole("link", { name: contactName }).click();
    await a.waitForURL(/\/admin\/messages\/[0-9a-f-]{36}$/);
    await expect(a.locator("main", { hasText: "Message from" })).toContainText(
      "<svg onload=window.__xss=2>",
    );
    await assertInert(a, "admin contact message");

    await a.goto("/admin/feedback");
    await expect(a.locator("main")).toContainText("<img src=x onerror=window.__xss=4>");
    await assertInert(a, "admin feedback");

    // From yesterday: the visit was completed an hour ago, which is yesterday in
    // India between midnight and 1 am (Part 14: this failed at 00:50 IST).
    const istDate = (d: Date) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
    const today = istDate(new Date());
    const yesterday = istDate(new Date(Date.now() - 86_400_000));
    const csvRes = await a.request.get(
      `/admin/reconciliation/export?from=${yesterday}&to=${today}`,
    );
    expect(csvRes.status()).toBe(200);
    const csv = await csvRes.text();
    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"",""pay"")"`);
    expect(csv).toContain(`"${STORED.practitioner}"`);
    // No cell anywhere starts with a formula character.
    for (const line of csv.trim().split("\r\n")) {
      for (const cell of line.match(/"(?:[^"]|"")*"/g) ?? []) {
        expect(cell.slice(1), cell).not.toMatch(/^[=+\-@\t\r]/);
      }
    }
    await adminCtx.close();

    // Practitioner view (inside the visibility window: completed an hour ago).
    const pracCtx = await browser.newContext(withTestIp());
    const pr = await pracCtx.newPage();
    trap(pr);
    await pr.goto("/login");
    await pr.getByLabel("Email address").fill(practitionerEmail);
    await pr.getByLabel("Password").fill(PASSWORD);
    await pr.getByRole("button", { name: "Sign in" }).click();
    await pr.waitForURL("**/practitioner");
    await assertInert(pr, "practitioner visits");
    await pr.goto(`/practitioner/visits/${bookingId}`);
    const visit = pr.locator("main:visible");
    await expect(visit).toContainText('<script>window.__xss="address"</script>');
    await expect(visit).toContainText("<svg onload=window.__xss=2>");
    await assertInert(pr, "practitioner visit");
    const maps = await pr.getByRole("link", { name: /maps/i }).getAttribute("href");
    expect(maps).toMatch(/^https:\/\/www\.google\.com\/maps\/search\//);
    await pracCtx.close();
  });
});
