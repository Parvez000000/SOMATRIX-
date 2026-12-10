/**
 * Two-factor recovery codes: 10 single-use codes, each 10 characters from the
 * Crockford base32 alphabet (50 bits), shown as XXXXX-XXXXX. Stored only as an
 * HMAC-SHA-256 keyed with a server secret, so a database leak alone does not
 * allow offline guessing.
 */
import { createHmac, randomInt } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const RECOVERY_CODE_COUNT = 10;

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    let raw = "";
    for (let i = 0; i < 10; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

/** Uppercase, strip spaces and hyphens, map look-alikes (Crockford). Null if malformed. */
export function normaliseRecoveryCode(input: string): string | null {
  const v = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(v) ? v : null;
}

export function hashRecoveryCode(normalised: string, key: string): string {
  return createHmac("sha256", key).update(`recovery:${normalised}`, "utf8").digest("hex");
}
