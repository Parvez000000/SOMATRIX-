/**
 * Shared Playwright fixtures (Part 11).
 *
 * - Every test gets its own client IP: the e2e server trusts
 *   `X-Forwarded-For` (TRUSTED_IP_HEADER), and each test sends a random
 *   address, so per-IP rate limits apply per test instead of across the run.
 * - Cloudflare Turnstile is replaced by a stand-in served FROM
 *   https://challenges.cloudflare.com (the browser still enforces the
 *   Content-Security-Policy against that origin) whose widget hands out
 *   Cloudflare's documented dummy token. The server checks tokens with the
 *   local stand-in in scripts/e2e/turnstile-stub.mjs.
 */
import { randomInt } from "node:crypto";

import { type BrowserContext, test as base } from "@playwright/test";

export * from "@playwright/test";

export const DUMMY_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export function testIp(): string {
  return `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}

/** Options for browser.newContext() with a fresh test IP. */
export function withTestIp<T extends object>(options?: T) {
  return { ...options, extraHTTPHeaders: { "x-forwarded-for": testIp() } };
}

const FAKE_TURNSTILE = `
(function () {
  var widgets = {};
  var n = 0;
  window.turnstile = {
    render: function (el, opts) {
      var id = "w" + (n += 1);
      var frame = document.createElement("iframe");
      frame.src = "${TURNSTILE_ORIGIN}/e2e-challenge";
      frame.title = "Security check";
      frame.width = "300";
      frame.height = "65";
      el.appendChild(frame);
      widgets[id] = opts;
      if (opts.callback) opts.callback("${DUMMY_TURNSTILE_TOKEN}");
      return id;
    },
    reset: function (id) {
      var o = widgets[id];
      if (o && o.callback) setTimeout(function () { o.callback("${DUMMY_TURNSTILE_TOKEN}"); }, 0);
    },
    remove: function (id) { delete widgets[id]; },
  };
})();
`;

/** Serves the Turnstile stand-in for one browser context. */
export async function fakeTurnstile(context: BrowserContext): Promise<void> {
  await context.route(`${TURNSTILE_ORIGIN}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/turnstile/v0/api.js")) {
      return route.fulfill({ contentType: "application/javascript", body: FAKE_TURNSTILE });
    }
    return route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Security check</title><p>Checked</p>",
    });
  });
}

export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => {
    await provide({ "x-forwarded-for": testIp() });
  },
  context: async ({ context }, provide) => {
    await fakeTurnstile(context);
    await provide(context);
  },
});
