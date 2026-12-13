#!/usr/bin/env node
/**
 * Stand-in for Google's sign-in (OpenID Connect), for the end-to-end tests
 * only. The app reaches it through GOOGLE_OAUTH_TEST_URL, which the env
 * schema allows only when APP_ENV=development.
 *
 *   GET  /authorize  a tiny "choose an account" page: the test types an email
 *                    and presses Continue (or Cancel);
 *   POST /authorize  sends the browser back to redirect_uri with a one-time code;
 *   POST /token      checks the client secret, the code and the PKCE verifier,
 *                    then answers with an (unsigned) ID token.
 *
 * An email starting with "unverified" gets email_verified=false.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.GOOGLE_STUB_PORT ?? 3102);
const CLIENT_ID = process.env.GOOGLE_STUB_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_STUB_CLIENT_SECRET;
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(
    "Set GOOGLE_STUB_CLIENT_ID and GOOGLE_STUB_CLIENT_SECRET (playwright.config.ts does).",
  );
  process.exit(1);
}
const ISSUER = `http://127.0.0.1:${PORT}`;
/** code -> what was asked for at /authorize */
const codes = new Map();

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 10_000) req.destroy();
    });
    req.on("end", () => resolve(new URLSearchParams(body)));
    req.on("error", reject);
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", ISSUER);
  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200).end("ok");
    return;
  }
  if (req.method === "GET" && url.pathname === "/authorize") {
    const p = url.searchParams;
    if (p.get("client_id") !== CLIENT_ID || p.get("code_challenge_method") !== "S256") {
      res.writeHead(400).end("bad request");
      return;
    }
    const hidden = ["redirect_uri", "state", "nonce", "code_challenge"]
      .map((k) => `<input type="hidden" name="${k}" value="${esc(p.get(k) ?? "")}">`)
      .join("");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><title>Test Google</title><main><h1>Choose an account</h1>
      <form method="post" action="/authorize">${hidden}
        <label>Email <input name="email" type="email"></label>
        <label>Name <input name="name" value="Asha Verma"></label>
        <button name="choice" value="ok">Continue</button>
        <button name="choice" value="cancel">Cancel</button>
      </form></main>`);
    return;
  }
  if (req.method === "POST" && url.pathname === "/authorize") {
    const f = await readBody(req);
    const back = new URL(f.get("redirect_uri") ?? "");
    back.searchParams.set("state", f.get("state") ?? "");
    if (f.get("choice") === "cancel") {
      back.searchParams.set("error", "access_denied");
    } else {
      const code = randomBytes(16).toString("hex");
      codes.set(code, {
        email: f.get("email") ?? "",
        name: f.get("name") ?? "",
        nonce: f.get("nonce") ?? "",
        challenge: f.get("code_challenge") ?? "",
        redirectUri: f.get("redirect_uri") ?? "",
      });
      back.searchParams.set("code", code);
    }
    res.writeHead(303, { Location: back.toString() }).end();
    return;
  }
  if (req.method === "POST" && url.pathname === "/token") {
    const f = await readBody(req);
    const entry = codes.get(f.get("code") ?? "");
    codes.delete(f.get("code") ?? "");
    const verifier = f.get("code_verifier") ?? "";
    const ok =
      entry &&
      f.get("client_id") === CLIENT_ID &&
      f.get("client_secret") === CLIENT_SECRET &&
      f.get("redirect_uri") === entry.redirectUri &&
      createHash("sha256").update(verifier).digest("base64url") === entry.challenge;
    if (!ok) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "invalid_grant" }));
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: ISSUER,
      aud: CLIENT_ID,
      azp: CLIENT_ID,
      iat: now,
      exp: now + 3600,
      nonce: entry.nonce,
      sub: `sub-${createHash("sha256").update(entry.email.toLowerCase()).digest("hex").slice(0, 20)}`,
      email: entry.email,
      email_verified: !entry.email.toLowerCase().startsWith("unverified"),
      name: entry.name,
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        id_token: `${b64url({ alg: "none" })}.${b64url(claims)}.`,
        token_type: "Bearer",
      }),
    );
    return;
  }
  res.writeHead(404).end();
}).listen(PORT, "127.0.0.1");
