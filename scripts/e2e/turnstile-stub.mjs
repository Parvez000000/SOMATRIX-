#!/usr/bin/env node
/**
 * Stand-in for Cloudflare Turnstile's siteverify API, for the end-to-end
 * tests only (the app reaches it through TURNSTILE_VERIFY_URL, which the env
 * schema allows only when APP_ENV=development). Accepts exactly the dummy
 * token the test widget hands out, with the e2e secret; refuses the rest.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.TURNSTILE_STUB_PORT ?? 3101);
const SECRET = process.env.TURNSTILE_STUB_SECRET;
if (!SECRET) {
  console.error("Set TURNSTILE_STUB_SECRET (playwright.config.ts does this for each run).");
  process.exit(1);
}
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200).end("ok");
    return;
  }
  if (req.method !== "POST" || req.url !== "/siteverify") {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  req.on("data", (c) => {
    body += c;
    if (body.length > 10_000) req.destroy();
  });
  req.on("end", () => {
    const form = new URLSearchParams(body);
    const success = form.get("secret") === SECRET && form.get("response") === TOKEN;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        success,
        hostname: "localhost",
        "error-codes": success ? [] : ["invalid-input-response"],
      }),
    );
  });
}).listen(PORT, "127.0.0.1");
