import { expect, test } from "./fixtures";

// Sign-in, sign-up and password pages use the branded frame (AuthShell):
// logo and tagline, what SOMATRIX does, the 112 note, and the form on a card.
for (const path of ["/login", "/signup", "/forgot-password"]) {
  test(`${path} shows SOMATRIX branding around the form`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("banner").getByRole("link", { name: /SOMATRIX/ })).toBeVisible();
    const about = page.getByRole("complementary", { name: /About SOMATRIX/ });
    await expect(about.getByText("Care That Comes to You.")).toBeVisible();
    await expect(about.getByRole("link", { name: "Book a Home Visit" })).toHaveAttribute(
      "href",
      "/book",
    );
    await expect(about.getByRole("link", { name: "112" })).toHaveAttribute("href", "tel:112");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });
}
