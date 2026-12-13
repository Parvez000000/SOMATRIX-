import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

import { ALL_PUBLIC_PAGES } from "./pages";

for (const path of ALL_PUBLIC_PAGES) {
  test(`${path} passes the axe accessibility check`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    const summary = results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
    }));
    expect(summary).toEqual([]);
  });
}

test("every page has one h1, a main landmark and a working skip link", async ({ page }) => {
  for (const path of ALL_PUBLIC_PAGES) {
    await page.goto(path);
    await expect(page.locator("h1"), path).toHaveCount(1);
    await expect(page.locator("main#main"), path).toHaveCount(1);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" }), path).toBeFocused();
  }
});

test("buttons and links are at least 44 px tall", async ({ page }) => {
  for (const path of ALL_PUBLIC_PAGES) {
    await page.goto(path);
    // Let the entrance animation (an 8 px slide) finish first: measuring a box
    // mid-slide can give a fractional height such as 43.999 px for a 44 px link.
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    const small = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          "main a, main button, header a, header button, footer a",
        ),
      ]
        .filter((el) => {
          // Links inside running text are exempt (WCAG 2.5.8 inline exception).
          if (el.closest("p, li:not(:has(> a:only-child)), dd, td")) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.height < 44;
        })
        .map(
          (el) =>
            `${el.tagName} "${el.textContent?.trim().slice(0, 40)}" ${Math.round(el.getBoundingClientRect().height)}px`,
        ),
    );
    expect(small, path).toEqual([]);
  }
});
