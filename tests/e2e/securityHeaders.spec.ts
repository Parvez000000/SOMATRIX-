/**
 * Part 11: security headers, the strict CSP in a real browser (with the
 * Turnstile widget on the booking form), CORS, method and size limits, and
 * rate limits answering 429 with Retry-After.
 */
import { expect, type Page, test, testIp, TURNSTILE_ORIGIN } from "./fixtures";

const KEY_PAGES = ["/", "/services", "/book", "/contact", "/track", "/login", "/signup", "/faq"];
const API_ROUTES: { method: "GET" | "POST"; path: string }[] = [
  { method: "POST", path: "/api/coverage-check" },
  { method: "POST", path: "/api/cron/retention" },
  { method: "POST", path: "/api/cron/credential-expiry" },
  { method: "GET", path: "/api/files/photo/00000000-0000-4000-8000-000000000000" },
  {
    method: "GET",
    path: "/api/files/credential/00000000-0000-4000-8000-000000000000/0",
  },
];

function directives(csp: string) {
  return new Map(
    csp.split(";").map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name!, values] as const;
    }),
  );
}

test.describe("security headers", () => {
  test("every key page has the full set, a fresh nonce and no-store", async ({ request }) => {
    const nonces = new Set<string>();
    for (const path of KEY_PAGES) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      const h = res.headers();
      const csp = directives(h["content-security-policy"] ?? "");
      const scripts = csp.get("script-src") ?? [];
      const nonce = scripts.find((s) => s.startsWith("'nonce-"));
      expect(nonce, path).toBeTruthy();
      nonces.add(nonce!);
      expect(scripts.join(" ")).not.toMatch(/unsafe-inline|unsafe-eval/);
      expect(csp.get("default-src")).toEqual(["'self'"]);
      expect(csp.get("frame-src")).toEqual([TURNSTILE_ORIGIN]);
      expect(csp.get("object-src")).toEqual(["'none'"]);
      expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
      expect(h["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
      expect(h["x-content-type-options"]).toBe("nosniff");
      expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(h["permissions-policy"]).toContain("camera=()");
      expect(h["cross-origin-opener-policy"]).toBe("same-origin");
      expect(h["x-frame-options"]).toBe("DENY");
      expect(h["x-powered-by"]).toBeUndefined();
      expect(h["cache-control"]).toContain("no-store");
      // The page's scripts carry the same nonce as the header.
      const html = await res.text();
      expect(html).toContain(`nonce="${nonce!.slice(7, -1)}"`);
    }
    expect(nonces.size).toBe(KEY_PAGES.length);
  });

  test("static files get the headers too (without a CSP nonce)", async ({ request, page }) => {
    await page.goto("/");
    const src = await page.locator("script[src^='/_next/static/']").first().getAttribute("src");
    const res = await request.get(src!);
    expect(res.status()).toBe(200);
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["strict-transport-security"]).toContain("max-age=31536000");
  });
});

async function collectCspErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text());
  });
  return errors;
}

test.describe("strict CSP in the browser", () => {
  test("public pages run with no CSP violations", async ({ page }) => {
    const errors = await collectCspErrors(page);
    for (const path of KEY_PAGES) await page.goto(path, { waitUntil: "networkidle" });
    // Client-side navigation too.
    await page.goto("/");
    await page.locator('a[href="/services"]:visible').first().click();
    await page.waitForURL("**/services");
    expect(errors).toEqual([]);
  });

  test("the booking form works with Turnstile under the strict CSP", async ({ page }) => {
    const errors = await collectCspErrors(page);
    const turnstile: string[] = [];
    page.on("request", (r) => {
      if (r.url().startsWith(TURNSTILE_ORIGIN)) turnstile.push(new URL(r.url()).pathname);
    });
    await page.goto("/book");
    await page.getByLabel(/Physiotherapy home visit/).check();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Full address of the home").fill("Flat 9, CSP Test Apartments");
    await page.getByLabel("Pin code").fill("110017");
    const min = await page.getByLabel("Preferred date").getAttribute("min");
    await page.getByLabel("Preferred date").fill(min!);
    await page.getByLabel(/^Morning/).check();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Step 3 of 3: About you" })).toBeVisible();
    // The widget loads from Cloudflare's host and runs its challenge in a frame.
    await expect(page.getByTestId("bot-check").locator("iframe")).toBeVisible();
    await page.getByLabel("Your name").fill("Test Guest");
    await page.getByLabel("Mobile number").fill(`8${String(Date.now()).slice(-9)}`);
    await page.getByLabel("Myself").check();
    await page.getByLabel("60 or above").check();
    await page.getByLabel(/may contact me by phone/).check();
    await page.getByLabel(/not an emergency service/).check();
    await page.getByRole("button", { name: "Send request" }).click();
    await page.waitForURL("**/book/received");
    await expect(page.locator("main:visible").getByTestId("reference")).toHaveText(
      /^SOM-[0-9A-Z]{5}-[0-9A-Z]{5}$/,
    );
    expect(turnstile).toContain("/turnstile/v0/api.js");
    expect(turnstile).toContain("/e2e-challenge");
    expect(errors).toEqual([]);
  });

  test("a request without a valid Turnstile token is refused", async ({ page, context }) => {
    // Swap the stand-in for one that never produces a token.
    await context.unrouteAll();
    await context.route(`${TURNSTILE_ORIGIN}/**`, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: "window.turnstile={render:function(){return 'x'},reset:function(){},remove:function(){}};",
      }),
    );
    await page.goto("/contact");
    const main = page.locator("main:visible");
    await main.getByLabel("Your name").fill("Test Guest");
    await main.getByRole("textbox", { name: /^Mobile number \(optional\)/ }).fill("9876543210");
    await main.getByLabel(/^Your message/).fill("Do you visit Saket?");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(main.getByText(/complete the security check/)).toBeVisible();
  });
});

test.describe("CORS: same-origin only", () => {
  test("no permissive CORS headers for another origin, and no preflight", async ({ request }) => {
    const evil = { Origin: "https://evil.example" };
    for (const r of API_ROUTES) {
      const res =
        r.method === "GET"
          ? await request.get(r.path, { headers: evil })
          : await request.post(r.path, { headers: evil, data: { pinCode: "110017" } });
      const h = res.headers();
      expect(h["access-control-allow-origin"], r.path).toBeUndefined();
      expect(h["access-control-allow-credentials"], r.path).toBeUndefined();
      const pre = await request.fetch(r.path, {
        method: "OPTIONS",
        headers: { ...evil, "Access-Control-Request-Method": r.method },
      });
      expect(pre.status(), r.path).toBe(405);
      expect(pre.headers()["access-control-allow-origin"]).toBeUndefined();
      expect(pre.headers()["access-control-allow-methods"]).toBeUndefined();
    }
    // A cross-site POST to the pin code check is refused outright.
    const forged = await request.post("/api/coverage-check", {
      headers: { ...evil, "x-somatrix-request": "1" },
      data: { pinCode: "110017" },
    });
    expect(forged.status()).toBe(403);
    // Pages too.
    const page = await request.get("/", { headers: evil });
    expect(page.headers()["access-control-allow-origin"]).toBeUndefined();
  });
});

test.describe("methods, sizes and rate limits", () => {
  test("wrong methods get 405 with Allow; large bodies get 413", async ({ request }) => {
    const get = await request.get("/api/coverage-check");
    expect(get.status()).toBe(405);
    expect(get.headers()["allow"]).toBe("POST");
    expect((await request.delete("/")).status()).toBe(405);
    expect((await request.put("/book", { data: "x" })).status()).toBe(405);
    const big = await request.post("/api/coverage-check", {
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify({ pinCode: "1".repeat(10_000) }),
    });
    expect(big.status()).toBe(413);
  });

  test("the pin code check answers 429 with Retry-After after 30 a minute", async ({
    playwright,
    baseURL,
  }) => {
    const ctx = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: {
        "x-forwarded-for": testIp(),
        Origin: baseURL!,
        "x-somatrix-request": "1",
      },
    });
    const statuses: number[] = [];
    let retryAfter: string | undefined;
    for (let i = 0; i < 31; i++) {
      const res = await ctx.post("/api/coverage-check", { data: { pinCode: "110017" } });
      statuses.push(res.status());
      if (res.status() === 429) retryAfter = res.headers()["retry-after"];
    }
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
    expect(Number(retryAfter)).toBeGreaterThan(0);
    await ctx.dispose();
  });

  test("every API route counts against 100 a minute per IP", async ({ playwright, baseURL }) => {
    const ctx = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { "x-forwarded-for": testIp() },
    });
    let last = 0;
    for (let i = 0; i < 101; i++) {
      last = (await ctx.post("/api/cron/retention")).status();
      if (i < 100) expect(last).toBe(404);
    }
    expect(last).toBe(429);
    await ctx.dispose();
  });

  test("the client cannot pick its own IP with another forwarding header", async ({
    playwright,
    baseURL,
  }) => {
    // Only X-Forwarded-For is trusted in this build; a spoofed X-Real-IP changes nothing.
    const ip = testIp();
    const ctx = await playwright.request.newContext({ baseURL });
    let last = 0;
    for (let i = 0; i < 101; i++) {
      last = (
        await ctx.post("/api/cron/retention", {
          headers: { "x-forwarded-for": ip, "x-real-ip": testIp() },
        })
      ).status();
    }
    expect(last).toBe(429);
    await ctx.dispose();
  });
});
