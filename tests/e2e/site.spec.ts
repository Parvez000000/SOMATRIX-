import { expect, test } from "./fixtures";

import { PUBLIC_PATHS } from "../../src/lib/publicPaths";

test.describe("Services page", () => {
  test("hides Chiropractic care and Dry cupping therapy when no qualifying practitioner exists", async ({
    page,
  }) => {
    // The e2e database has both services ACTIVE but no approved practitioner (scripts/e2e/prepare-db.mjs).
    await page.goto("/services");
    const list = page.getByTestId("service-list");
    await expect(list.getByRole("heading", { name: "Physiotherapy home visit" })).toBeVisible();
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/chiropractic/i);
    expect(text).not.toMatch(/cupping/i);
  });

  test("lists the concerns separately, as reasons for an assessment", async ({ page }) => {
    await page.goto("/services");
    await expect(page.getByRole("heading", { name: "Common concerns" })).toBeVisible();
    await expect(page.getByText("Cervical / neck pain")).toBeVisible();
    await expect(page.getByText(/not a promise that it can be treated/)).toBeVisible();
  });
});

test.describe("site header", () => {
  test("offers Sign in next to the booking button, on phones inside the menu", async ({ page }) => {
    await page.goto("/");
    const header = page.getByRole("banner");
    const menu = header.getByRole("button", { name: "Menu" });
    if (await menu.isVisible()) await menu.click();
    const signIn = header.getByRole("link", { name: "Sign in", exact: true });
    await expect(signIn).toBeVisible();
    await signIn.click();
    await page.waitForURL("**/login");
    await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  });

  // Tablet to wide desktop: every header item stays on one line and is
  // vertically centred, whichever layout (menu button or full nav) shows.
  for (const width of [768, 1024, 1180, 1280, 1440, 1920]) {
    test(`keeps every header item on one line and centred at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const header = page.getByRole("banner");
      await expect(header.getByRole("link", { name: /SOMATRIX/ })).toBeVisible();
      const problems = await header.evaluate((el) => {
        const row = el.firstElementChild as HTMLElement;
        const rowBox = row.getBoundingClientRect();
        const rowCentre = rowBox.top + rowBox.height / 2;
        const out: string[] = [];
        const items = row.querySelectorAll<HTMLElement>("a, button, [data-header-text]");
        for (const item of items) {
          const box = item.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue; // hidden at this width
          // Each text run inside the item must sit on a single line.
          const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
            if (lines.size > 1)
              out.push(`"${n.textContent.trim()}" wraps onto ${lines.size} lines`);
          }
          const centre = box.top + box.height / 2;
          if (Math.abs(centre - rowCentre) > 2) {
            out.push(
              `"${item.innerText.trim()}" is ${Math.round(centre - rowCentre)}px off centre`,
            );
          }
        }
        if (row.scrollWidth > row.clientWidth + 1) out.push("the header row overflows sideways");
        return out;
      });
      expect(problems).toEqual([]);
    });
  }
});

test.describe("pin code check", () => {
  test("says when a pin code is covered, with the locality", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Your pin code").fill("110017");
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.getByText("Yes, we visit E2E test locality (110017).")).toBeVisible();
  });

  test("says politely when a pin code is not covered", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Your pin code").fill("400001");
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.getByText("We do not visit 400001 yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "contact us" })).toBeVisible();
  });

  test("explains a malformed pin code without calling the server", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Your pin code").fill("0123");
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.getByText(/Enter your 6-digit pin code/)).toBeVisible();
  });

  test("the endpoint answers only covered/locality, and refuses other sites and bad input", async ({
    request,
    baseURL,
  }) => {
    const ok = await request.post("/api/coverage-check", {
      data: { pinCode: "110017" },
      headers: { Origin: baseURL!, "Sec-Fetch-Site": "same-origin", "X-Somatrix-Request": "1" },
    });
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toEqual({ covered: true, locality: "E2E test locality" });

    const cross = await request.post("/api/coverage-check", {
      data: { pinCode: "110017" },
      headers: { Origin: "https://example.com", "Sec-Fetch-Site": "cross-site" },
    });
    expect(cross.status()).toBe(403);

    // Same origin but without the custom CSRF header (Part 10).
    const noHeader = await request.post("/api/coverage-check", {
      data: { pinCode: "110017" },
      headers: { Origin: baseURL!, "Sec-Fetch-Site": "same-origin" },
    });
    expect(noHeader.status()).toBe(403);

    const extra = await request.post("/api/coverage-check", {
      data: { pinCode: "110017", admin: true },
      headers: { Origin: baseURL!, "Sec-Fetch-Site": "same-origin", "X-Somatrix-Request": "1" },
    });
    expect(extra.status()).toBe(400);

    const get = await request.get("/api/coverage-check?pinCode=110017");
    expect(get.status()).toBe(405);
  });
});

test.describe("contact form", () => {
  test("shows plain errors, then sends the message", async ({ page }) => {
    await page.goto("/contact");
    // The server checks the Turnstile token before the fields, so wait until the
    // widget has handed one out; submitting sooner gets the security-check error.
    await expect(page.locator('input[name="botCheckToken"]')).not.toHaveValue("");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Please check the form")).toBeVisible();
    await expect(page.getByText(/Your name is required/)).toBeVisible();

    await page.getByLabel("Your name").fill("Test Tester");
    await page.getByRole("textbox", { name: /^Mobile number \(optional\)/ }).fill("9876543210");
    await page.getByLabel("Your message").fill("Do you visit Saket?");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Message sent")).toBeVisible();
  });
});

test.describe("SEO basics", () => {
  test("robots.txt and sitemap.xml list only public pages", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
    expect(locs.sort()).toEqual([...PUBLIC_PATHS].sort());
    for (const text of [robots, sitemap]) {
      expect(text).not.toMatch(
        /\/(admin|ops|account|practitioner\/|login|signup|invite|reset-password|verify-email|security|design-system|book)\b/,
      );
    }
  });

  test("each public page has its own title and description", async ({ page }) => {
    const titles = new Set<string>();
    for (const path of PUBLIC_PATHS) {
      await page.goto(path);
      const title = await page.title();
      expect(title, path).toMatch(/SOMATRIX/);
      titles.add(title);
      await expect(page.locator('meta[name="description"]'), path).toHaveAttribute(
        "content",
        /.{40,}/,
      );
    }
    expect(titles.size).toBe(PUBLIC_PATHS.length);
  });

  test("unknown pages answer 404 with a reference", async ({ page }) => {
    const res = await page.goto("/this-page-does-not-exist");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "We could not find that page" })).toBeVisible();
    await expect(page.getByText(/Reference: [0-9a-f-]{36}/)).toBeVisible();
  });
});
