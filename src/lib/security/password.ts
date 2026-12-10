/**
 * Password hashing with argon2id (CLAUDE.md security rule 7). The pepper
 * (PASSWORD_PEPPER) is passed as argon2's secret input, so a leaked database
 * alone is not enough to test password guesses. Pure: the pepper is a
 * parameter, so this can be unit tested. Password rules live in
 * ./passwordPolicy.ts.
 */
import { type Algorithm, hash, verify } from "@node-rs/argon2";

/** OWASP Password Storage Cheat Sheet minimum for argon2id. */
const OPTIONS = {
  algorithm: 2 as Algorithm, // Algorithm.Argon2id (const enum, inlined for isolatedModules)
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export async function hashPassword(password: string, pepper: string): Promise<string> {
  return hash(password, { ...OPTIONS, secret: Buffer.from(pepper, "utf8") });
}

export async function verifyPassword(
  storedHash: string,
  password: string,
  pepper: string,
): Promise<boolean> {
  try {
    return await verify(storedHash, password, { secret: Buffer.from(pepper, "utf8") });
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;

/**
 * Spends the same time as a real verification when there is no account (or no
 * password yet), so login timing does not reveal whether an email exists.
 */
export async function verifyAgainstDummy(password: string, pepper: string): Promise<false> {
  dummyHash ??= hashPassword("somatrix-timing-equaliser-not-a-real-password", pepper);
  await verifyPassword(await dummyHash, password, pepper);
  return false;
}
