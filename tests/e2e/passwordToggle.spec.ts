/**
 * The Show / Hide password button (src/components/ui/PasswordInput.tsx) on
 * every page that asks for a password: it toggles with mouse and keyboard,
 * keeps what was typed, leaves the field's name and autocomplete alone, and
 * hides the password again when the form is submitted.
 *
 * Test data only (the throwaway e2e database).
 */
import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import pg from "pg";

import { expect, type Locator, type Page, test } from "./fixtures";
import { hashPassword } from "../../src/lib/security/password";
import { e2eUrls } from "../../scripts/e2e/db.mjs";

const admin =
  process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";
const PASSWORD = "quiet harbour lantern";

async function makeCustomer(): Promise<string> {
  const email = `e2e-toggle-${randomUUID()}@example.test`;
  const hash = await hashPassword(PASSWORD, process.env.E2E_PASSWORD_PEPPER!);
  const client = new pg.Client({ connectionString: e2eUrls(admin).migrator });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO "User" (id, email, "passwordHash", name, role, status, "emailVerifiedAt", "updatedAt")
       VALUES (gen_random_uuid(), $1, $2, 'Test Toggle Customer', 'CUSTOMER', 'ACTIVE', now(), now())`,
      [email, hash],
    );
  } finally {
    await client.end();
  }
  return email;
}

/** The toggle button that belongs to a password box. */
async function toggleFor(page: Page, input: Locator): Promise<Locator> {
  const id = await input.getAttribute("id");
  return page.locator(`button[aria-controls="${id}"]`);
}

async function expectToggles(page: Page, input: Locator, typed: string) {
  const name = await input.getAttribute("name");
  const autocomplete = await input.getAttribute("autocomplete");
  const button = await toggleFor(page, input);

  await input.fill(typed);
  await expect(input).toHaveAttribute("type", "password");
  await expect(button).toHaveAccessibleName("Show password");

  await button.click();
  await expect(input).toHaveAttribute("type", "text");
  await expect(input).toHaveValue(typed);
  await expect(button).toHaveAccessibleName("Hide password");
  await expect(page.getByText("Your password is shown.")).toBeAttached();
  // Password managers rely on these staying put.
  await expect(input).toHaveAttribute("name", name!);
  await expect(input).toHaveAttribute("autocomplete", autocomplete!);
  await expect(input).toHaveAttribute("spellcheck", "false");

  // Keyboard: the button is reachable and works with Enter and Space.
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(input).toHaveAttribute("type", "password");
  await page.keyboard.press("Space");
  await expect(input).toHaveAttribute("type", "text");
  await page.keyboard.press("Space");
  await expect(input).toHaveAttribute("type", "password");
  await expect(input).toHaveValue(typed);

  // At least 44 px to tap.
  const box = await button.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
}

for (const path of ["/login", "/signup", "/reset-password?token=e2e-not-a-real-token"]) {
  test(`${path.split("?")[0]} has a Show / Hide password button`, async ({ page }) => {
    await page.goto(path);
    const inputs = page.locator('main input[name="password"]');
    await expect(inputs).toHaveCount(1);
    await expectToggles(page, inputs.first(), "quiet garden lamp");
  });
}

test("sign-in hides the password again after submitting, and passes axe while shown", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(`nobody-${randomUUID()}@example.test`);
  const input = page.getByLabel("Password", { exact: true });
  await input.fill("not the right one");
  await (await toggleFor(page, input)).click();
  await expect(input).toHaveAttribute("type", "text");

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);

  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "password");
  await expect(page.getByRole("button", { name: "Show password" })).toBeVisible();
});

test("change password: each password box has its own button", async ({ page }) => {
  const email = await makeCustomer();
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));

  await page.goto("/security");
  const current = page.getByLabel("Current password", { exact: true });
  const next = page.getByLabel("New password", { exact: true });
  await expectToggles(page, current, "old words here");
  await expectToggles(page, next, "new words here now");

  // Showing one box leaves the other hidden.
  await (await toggleFor(page, current)).click();
  await expect(current).toHaveAttribute("type", "text");
  await expect(next).toHaveAttribute("type", "password");
});
