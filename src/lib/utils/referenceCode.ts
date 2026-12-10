/**
 * Booking reference codes: 10 random characters from the Crockford base32
 * alphabet (50 bits of randomness), never sequential. Shown as SOM-XXXXX-XXXXX.
 */
import { randomInt } from "node:crypto";

export const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 10;
const RAW_PATTERN = /^[0-9A-HJKMNP-TV-Z]{10}$/;

export function generateReferenceCode(): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CROCKFORD_ALPHABET[randomInt(32)];
  return out;
}

export function formatReferenceCode(raw: string): string {
  return `SOM-${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/**
 * Accepts what a person might type ("som-abcde-12345", spaces, I/L for 1,
 * O for 0) and returns the stored 10-character form, or null.
 */
export function parseReferenceCode(input: string): string | null {
  let s = input.toUpperCase().replace(/[\s\-_]/g, "");
  if (s.startsWith("SOM")) s = s.slice(3);
  s = s.replace(/[IL]/g, "1").replace(/O/g, "0");
  return RAW_PATTERN.test(s) ? s : null;
}
