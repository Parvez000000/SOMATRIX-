/**
 * Part 6: the request form, the request received page and tracking, for a
 * guest and for a signed-in customer. Set SCREENSHOT_DIR to save full-page
 * screenshots of each screen (phone-375 project only).
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, fakeTurnstile, type Page, test, type TestInfo, withTestIp } from "./fixtures";

/** The one sentence the received page must say. "confirmed" may appear only inside it. */
const NOT_CONFIRMED =
  "Request received. A SOMATRIX representative will contact you. This is not a confirmed visit yet.";

function uniqueMobile(): string {
  return `9${String(Date.now()).slice(-5)}${String(Math.floor(Math.random() * 10_000)).padStart(4, "0")}`;
}

async function shot(page: Page, info: TestInfo, name: string) {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir || info.project.name !== "phone-375") return;
  // The sticky phone bar would be painted mid-page in a full-page capture.
  await page.screenshot({
    path: join(dir, `${name}.png`),
    fullPage: true,
    style: "div.fixed.bottom-0 { display: none !important; }",
  });
}

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

async function fillStep1(page: Page) {
  await expect(page.getByRole("heading", { name: "Step 1 of 3: What you need" })).toBeVisible();
  await page.getByLabel(/Physiotherapy home visit/).check();
  await page.getByRole("button", { name: "Continue" }).click();
}

async function fillStep2(page: Page, pin = "110017") {
  await expect(page.getByRole("heading", { name: "Step 2 of 3: Where and when" })).toBeVisible();
  await page.getByLabel("Full address of the home").fill("Flat 4B, E2E Test Apartments");
  await page.getByLabel("Pin code").fill(pin);
  // Locality is required and is filled in by the pin code check (a fetch), so
  // wait for it on a covered pin code; clicking Continue sooner is a race.
  if (pin === "110017") await expect(page.getByLabel("Locality")).toHaveValue("E2E test locality");
  const min = await page.getByLabel("Preferred date").getAttribute("min");
  await page.getByLabel("Preferred date").fill(min!);
  await page.getByLabel(/^Morning/).check();
}

async function fillStep3(page: Page, mobile: string) {
  await expect(page.getByRole("heading", { name: "Step 3 of 3: About you" })).toBeVisible();
  await page.getByLabel("Your name").fill("Test Guest");
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByLabel("Myself").check();
  await page.getByLabel("60 or above").check();
  await page.getByLabel("Short description").fill("E2E secret knee note");
  await page.getByLabel(/may contact me by phone/).check();
  await page.getByLabel(/not an emergency service/).check();
}

async function sendRequest(page: Page, info: TestInfo, mobile: string, screenshots = false) {
  await page.goto("/book");
  await expect(page.getByRole("heading", { name: "Step 1 of 3: What you need" })).toBeVisible();
  if (screenshots) await shot(page, info, "book-step1-375px");
  await fillStep1(page);
  await fillStep2(page);
  await expect(page.getByText("Yes, we visit E2E test locality.")).toBeVisible();
  await expect(page.getByLabel("Locality")).toHaveValue("E2E test locality");
  if (screenshots) {
    await expectAccessible(page);
    await shot(page, info, "book-step2-375px");
  }
  await page.getByRole("button", { name: "Continue" }).click();
  await fillStep3(page, mobile);
  if (screenshots) {
    await expectAccessible(page);
    await shot(page, info, "book-step3-375px");
  }
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL("**/book/received");
  const reference = (
    await page.locator("main:visible").getByTestId("reference").innerText()
  ).trim();
  expect(reference).toMatch(/^SOM-[0-9A-Z]{5}-[0-9A-Z]{5}$/);
  return reference;
}

test.describe("request form", () => {
  test("a guest sends a request, sees it received (never confirmed) and follows it", async ({
    page,
  }, info) => {
    const mobile = uniqueMobile();
    const reference = await sendRequest(page, info, mobile, true);

    const main = page.locator("main:visible");
    await expect(main.locator("form")).toHaveCount(0);
    await expect(main).toContainText(NOT_CONFIRMED);
    const text = (await main.innerText()).replace(NOT_CONFIRMED, "");
    expect(text).not.toMatch(/\bconfirmed\b/i);
    expect(text).not.toMatch(/within \d+|call you (back )?(in|by|within)/i);
    await expect(main.getByText("If this is urgent, call 112")).toBeVisible();
    await shot(page, info, "book-received-375px");

    // The grant cookie lets this browser see it on /track straight away.
    await page.getByRole("link", { name: "Track this request" }).click();
    await expect(page.locator("main:visible").getByText(reference).first()).toBeVisible();
    await expect(page.getByText("Status now")).toBeVisible();
    const tracked = await page.locator("main:visible").innerText();
    for (const secret of ["E2E Test Apartments", "E2E secret knee note", mobile, "Test Guest"]) {
      expect(tracked).not.toContain(secret);
    }
    await expectAccessible(page);
    await shot(page, info, "track-request-375px");

    // Ask to cancel: no charge before confirmation, and the status does not change.
    const cancel = page.locator("main:visible details", { hasText: "Ask to cancel" });
    await cancel.locator("summary").click();
    await expect(cancel.getByText("No charge applies at this stage.")).toBeVisible();
    await shot(page, info, "track-cancel-375px");
    await cancel.getByRole("button", { name: "Send cancellation request" }).click();
    await expect(
      page.locator("main:visible").getByText("You asked to cancel this request"),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.locator("main:visible").getByText("You asked to cancel this request"),
    ).toBeVisible();
    await expect(page.locator("main:visible")).toContainText("Request received");

    // Forget it, then look it up again with the reference and mobile number.
    await page.getByRole("button", { name: /Close this request/ }).click();
    await expect(page.getByLabel("Request reference")).toBeVisible();
    await shot(page, info, "track-lookup-375px");
    await page.getByLabel("Request reference").fill(reference);
    await page.getByLabel("Mobile number").fill("9000000000");
    await page.getByRole("button", { name: "Show my request" }).click();
    await expect(
      page.getByText("We could not find a request with that reference and mobile number."),
    ).toBeVisible();
    await page.getByLabel("Mobile number").fill(mobile);
    await page.getByRole("button", { name: "Show my request" }).click();
    await expect(page.locator("main:visible").getByText(reference).first()).toBeVisible();
  });

  test("an unknown reference gets the same answer as a wrong mobile number", async ({
    page,
    browser,
  }) => {
    const freshContext = await browser.newContext(withTestIp());
    await fakeTurnstile(freshContext);
    const fresh = await freshContext.newPage();
    await fresh.goto("/track");
    await fresh.getByLabel("Request reference").fill("SOM-ABCDE-12345");
    await fresh.getByLabel("Mobile number").fill("9876543210");
    await fresh.getByRole("button", { name: "Show my request" }).click();
    await expect(
      fresh.getByText(
        "We could not find a request with that reference and mobile number. Please check both and try again.",
      ),
    ).toBeVisible();
    await freshContext.close();
    expect(page).toBeTruthy();
  });

  test("refuses a pin code outside coverage and keeps the customer on step 2", async ({ page }) => {
    await page.goto("/book");
    await fillStep1(page);
    await fillStep2(page, "400001");
    await expect(page.getByText("We do not cover this area yet").first()).toBeVisible();
    await page.getByLabel("Locality").fill("Somewhere");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Step 2 of 3: Where and when" })).toBeVisible();
    await expect(page.getByRole("link", { name: "contact us" }).first()).toBeVisible();
  });

  test("asks for a choice, and for the guardian declaration for under-18s", async ({ page }) => {
    await page.goto("/book");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText(/Please choose one option/).first()).toBeVisible();
    await fillStep1(page);
    await fillStep2(page);
    await page.getByRole("button", { name: "Continue" }).click();
    await fillStep3(page, uniqueMobile());
    await page.getByLabel("Under 18").check();
    await expect(page.getByText("A parent or guardian must make the request")).toBeVisible();
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByText(/confirm you are the parent or guardian/).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Step 3 of 3: About you" })).toBeVisible();
    // Earlier answers were kept.
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByLabel("Pin code")).toHaveValue("110017");
  });
});

test.describe("signed-in customer", () => {
  test("sends a request and follows it in their account", async ({ page }, info) => {
    test.skip(info.project.name !== "phone-375", "one account flow is enough");
    const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
    const password = "calm river under old bridge";

    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Test Customer");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Mobile number").fill(uniqueMobile());
    await page.getByLabel("Password").fill(password);
    await page.getByLabel(/privacy notice/).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Please check your email.")).toBeVisible();

    const link = await verificationLink(email);
    await page.goto(link);
    await page.getByRole("button", { name: "Confirm my email" }).click();
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/account");

    // The public header now offers the account instead of "Sign in" (phone menu).
    await page.goto("/");
    await page.getByRole("banner").getByRole("button", { name: "Menu" }).click();
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Your account" }),
    ).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toHaveCount(0);

    const reference = await sendRequest(page, info, uniqueMobile());
    await page.getByRole("link", { name: "Go to your account" }).click();
    await expect(page.locator("main:visible").getByText(reference).first()).toBeVisible();
    // The account pages carry the site's branding: logo header, account
    // links (current page marked), a help note with 112, and the footer.
    await expect(page.getByRole("banner").getByRole("link", { name: /SOMATRIX/ })).toBeVisible();
    const accountNav = page.getByRole("navigation", { name: "Your account" });
    await expect(accountNav.getByRole("link", { name: "Your visit requests" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const help = page.getByRole("complementary", { name: "Help with your account" });
    await expect(help.getByRole("link", { name: "112" })).toHaveAttribute("href", "tel:112");
    await expect(page.getByRole("contentinfo")).toBeVisible();
    await expectAccessible(page);
    await shot(page, info, "account-list-375px");
    await page.getByRole("link", { name: new RegExp(`See progress.*${reference}`) }).click();
    await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible();
    await expect(page.locator("main:visible")).not.toContainText("E2E Test Apartments");
    await expectAccessible(page);
    await shot(page, info, "account-request-375px");

    // The account links lead to the privacy and security pages in the same frame.
    await accountNav.getByRole("link", { name: "Sign-in and security" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Sign-in and security" }),
    ).toBeVisible();
    await expect(accountNav.getByRole("link", { name: "Sign-in and security" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await accountNav.getByRole("link", { name: "Privacy and your data" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Your privacy and your data" }),
    ).toBeVisible();
    await expectAccessible(page);
  });
});

/** Reads the verification link from the development outbox (.dev-outbox). */
async function verificationLink(email: string): Promise<string> {
  const dir = join(process.cwd(), ".dev-outbox");
  for (let attempt = 0; attempt < 20; attempt++) {
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const name of names.sort().reverse()) {
      const body = await readFile(join(dir, name), "utf8");
      if (body.startsWith(`To: ${email}\n`)) {
        const m = /(https?:\/\/\S*\/verify-email\?token=\S+)/.exec(body);
        if (m) return new URL(m[1]!).pathname + new URL(m[1]!).search;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("verification email not found");
}
