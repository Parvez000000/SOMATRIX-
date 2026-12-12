import { expect, test, TURNSTILE_ORIGIN } from "./fixtures";

import { ALL_PUBLIC_PAGES, BANNED } from "./pages";

test.describe("copy and anti-template rules", () => {
  for (const path of ALL_PUBLIC_PAGES) {
    test(`${path} follows the copy rules`, async ({ page }) => {
      const res = await page.goto(path, { waitUntil: "networkidle" });
      expect(res).not.toBeNull();
      // Whole HTML, including metadata and the framework's data payload.
      const html = await page.content();
      expect(html).not.toMatch(BANNED);

      const text = await page.evaluate(() => document.body.innerText);
      // No emoji used as icons or bullets.
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      // Vague calls to action and template words.
      expect(text).not.toMatch(
        /\b(get started|revolutioni[sz]e|seamless|cutting-edge|unlock|empower|elevate|journey|game-changer)\b/i,
      );

      const styles = await page.evaluate(() => {
        const problems: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("body *")) {
          const s = getComputedStyle(el);
          if (s.backgroundImage.includes("gradient")) problems.push(`gradient on ${el.tagName}`);
          if (s.backdropFilter && s.backdropFilter !== "none")
            problems.push(`backdrop blur on ${el.tagName}`);
          if (s.backgroundClip === "text" || s.webkitBackgroundClip === "text")
            problems.push(`gradient text on ${el.tagName}`);
        }
        return problems;
      });
      expect(styles).toEqual([]);
    });
  }

  test("no third-party requests except Turnstile: fonts and scripts are served by the site", async ({
    page,
    baseURL,
  }) => {
    const origin = new URL(baseURL!).origin;
    const external: string[] = [];
    page.on("request", (r) => {
      const url = r.url();
      // Cloudflare Turnstile (Part 11) is the only allowed third party.
      if (url.startsWith(`${TURNSTILE_ORIGIN}/`)) return;
      if (!url.startsWith(origin) && !url.startsWith("data:")) external.push(url);
    });
    for (const path of ALL_PUBLIC_PAGES) await page.goto(path, { waitUntil: "networkidle" });
    expect(external).toEqual([]);
  });

  test("the home page says it is not an emergency service and points to 112", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Not an emergency service").first()).toBeVisible();
    await expect(page.locator('a[href="tel:112"]').first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Care That Comes to You.");
  });
});
