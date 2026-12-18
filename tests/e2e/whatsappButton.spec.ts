/**
 * The floating "Any queries? WhatsApp us!" button
 * (src/components/ui/WhatsAppButton.tsx): on every public page, opens
 * wa.me with the greeting typed in, and never covers the phone sticky bar.
 */
import { expect, test } from "./fixtures";

const GREETING = "Hello SOMATRIX, I have a question about a home visit.";

for (const path of ["/", "/services", "/contact", "/book"]) {
  test(`WhatsApp button on ${path}`, async ({ page }) => {
    await page.goto(path);
    const button = page.getByRole("link", { name: /Any queries\? WhatsApp us!/ });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute(
      "href",
      `https://wa.me/919289614869?text=${encodeURIComponent(GREETING)}`,
    );
    await expect(button).toHaveAttribute("target", "_blank");
    await expect(button).toHaveAttribute("rel", "noopener noreferrer");
  });
}

test("WhatsApp button sits above the phone sticky bar and is a large target", async ({
  page,
}, info) => {
  await page.goto("/");
  const button = page.getByTestId("whatsapp-button");
  const box = await button.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  if (info.project.name === "phone-375") {
    const bar = await page.getByRole("complementary", { name: "Book or call" }).boundingBox();
    expect(bar).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(bar!.y);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  }
});

test("the end of the page can scroll clear of the WhatsApp button", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const button = await page.getByTestId("whatsapp-button").boundingBox();
  const lastLink = await page.locator("footer a").last().boundingBox();
  expect(button && lastLink).toBeTruthy();
  const overlaps =
    lastLink!.x < button!.x + button!.width &&
    lastLink!.x + lastLink!.width > button!.x &&
    lastLink!.y < button!.y + button!.height &&
    lastLink!.y + lastLink!.height > button!.y;
  expect(overlaps).toBe(false);
});
