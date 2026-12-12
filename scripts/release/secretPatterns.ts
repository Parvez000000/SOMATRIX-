/**
 * What a leaked secret looks like (Part 12): shared by npm run check:env and
 * npm run check:bundle. Nothing here ever prints a matched value.
 */
import { createHash } from "node:crypto";

/** Cloudflare's documented Turnstile test keys: public, never valid outside tests. */
export const TURNSTILE_TEST_KEY = /^[123]x0{20,}[A-Z]{2}$/;

/** Common shapes of real credentials, for scanning code and the browser bundle. */
export const SECRET_PATTERNS: readonly { name: string; re: RegExp }[] = [
  {
    name: "database or Redis URL with a password",
    re: /\b(?:postgres(?:ql)?|redis|rediss|mysql|mongodb(?:\+srv)?):\/\/[^\s:@/"'`]+:[^\s@/"'`]+@[^\s/"'`]+/g,
  },
  { name: "private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: "AWS-style access key id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: "Resend API key", re: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/g },
  { name: "Stripe-style secret key", re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { name: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "Turnstile secret key", re: /\b0x4AAAAAAA[A-Za-z0-9_-]{25,}\b/g },
  { name: "Upstash REST token", re: /\bA[A-Za-z0-9]{3}AAIj[A-Za-z0-9_-]{30,}\b/g },
];

/** Hosts and passwords that only ever appear in examples and tests. */
const DUMMY_HOSTS =
  /@(?:localhost|127\.0\.0\.1|\[::1\]|(?:[\w-]+\.)*example\.(?:com|org|net)|host)(?:[:/?]|$)/i;
const DUMMY_PASSWORDS = /:(?:PASSWORD|password|pass|secret|postgres|x+|\*+|\$\{[^}]+\}|<[^>]+>)@/;

/** True when a pattern match is an obvious example (example.com, localhost, "PASSWORD"). */
export function isDummyMatch(match: string): boolean {
  return DUMMY_HOSTS.test(match) || DUMMY_PASSWORDS.test(match);
}

export function findSecretPatterns(text: string): { name: string; index: number }[] {
  const hits: { name: string; index: number }[] = [];
  for (const { name, re } of SECRET_PATTERNS) {
    for (const m of text.matchAll(re)) {
      if (!isDummyMatch(m[0])) hits.push({ name, index: m.index ?? 0 });
    }
  }
  return hits;
}

/** The password part of a connection URL, when it has one. */
export function urlPassword(value: string): string | null {
  try {
    const u = new URL(value);
    return u.password ? decodeURIComponent(u.password) : null;
  } catch {
    return null;
  }
}

/**
 * Short one-way fingerprint of a secret value, safe to copy between
 * deployment dashboards to prove two stages do not share a secret.
 */
export function fingerprint(value: string): string {
  return createHash("sha256")
    .update(`somatrix-env-fingerprint:v1:${value}`)
    .digest("hex")
    .slice(0, 16);
}

/** Shannon entropy in bits per character. */
export function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

/** Does a value look like a credential (for NEXT_PUBLIC_ values)? Returns why, or null. */
export function secretLikeValue(value: string): string | null {
  if (findSecretPatterns(value).length > 0) return "it matches a known credential pattern";
  if (urlPassword(value)) return "it is a URL with a password";
  if (value.length >= 32 && /^[A-Za-z0-9+/=_-]+$/.test(value) && entropy(value) >= 4.2) {
    return "it is a long random string";
  }
  return null;
}
