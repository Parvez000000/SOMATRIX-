#!/usr/bin/env node
/**
 * Part 14: checks the app server's own log lines from an end-to-end run for
 * personal or secret data (CLAUDE.md security rule 6: never log passwords,
 * tokens, mobile numbers, addresses or health-related text).
 *
 *   npm run test:e2e 2>&1 | tee e2e-output.log
 *   npm run check:logs -- e2e-output.log
 *
 * Only lines Playwright prints from the web server ("[WebServer] ...") are
 * checked: that is what the app writes to stdout/stderr. The patterns are the
 * values the e2e specs type into forms, plus generic shapes (Indian mobile
 * numbers, session-sized tokens, Authorization headers, ciphertext). Exits 1
 * and prints the line numbers (never the matched text) when anything is found.
 */
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/e2e/scan-logs.mjs <e2e output file>");
  process.exit(2);
}

/** Values typed by tests/e2e specs: passwords, addresses and health text. */
const KNOWN_VALUES = [
  "quiet harbour lantern 77",
  "quiet meadow lantern 91",
  "quiet orchard lantern 42",
  "E2E Test Apartments",
  "E2E Visit Residency",
  "CSP Test Apartments",
  "E2E Ops Apartments",
  "E2E Receipt Residency",
  "E2E secret knee note",
  "Knee pain",
];

const PATTERNS = [
  { name: "Indian mobile number", re: /(?<![\d.])(?:\+91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/ },
  { name: "Authorization header", re: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i },
  { name: "session or one-time token", re: /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/ },
  { name: "encrypted field value", re: /\bv1\.[A-Za-z0-9_-]{1,32}\.[A-Za-z0-9_-]{16}\./ },
  { name: "password field", re: /"password"\s*:/i },
];

const lines = readFileSync(file, "utf8").split(/\r?\n/);
const server = lines
  .map((text, i) => ({ text, n: i + 1 }))
  .filter((l) => l.text.startsWith("[WebServer]"));

if (server.length === 0) {
  console.error("[scan-logs] No [WebServer] lines found: is this the output of npm run test:e2e?");
  process.exit(2);
}

const findings = [];
for (const { text, n } of server) {
  const body = text.slice("[WebServer]".length);
  for (const value of KNOWN_VALUES) {
    if (body.toLowerCase().includes(value.toLowerCase()))
      findings.push({ n, what: "test data value" });
  }
  for (const p of PATTERNS) if (p.re.test(body)) findings.push({ n, what: p.name });
}

if (findings.length > 0) {
  for (const f of findings) console.error(`[scan-logs] line ${f.n}: ${f.what}`);
  console.error(`[scan-logs] ${findings.length} finding(s) in ${server.length} server log lines.`);
  process.exit(1);
}
console.log(`[scan-logs] ${server.length} server log lines checked: no personal or secret data.`);
