/**
 * Password rules (Part 3): 10 to 128 characters, not a very common password,
 * not the account's own email or name. Pure, so it can be unit tested. The
 * messages are safe to show and never repeat the password.
 */
import { COMMON_PASSWORDS_TEXT } from "./commonPasswords.data";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./password";

let common: Set<string> | null = null;
function commonPasswords(): Set<string> {
  common ??= new Set(COMMON_PASSWORDS_TEXT.split("\n"));
  return common;
}

export type PasswordProblem = "TOO_SHORT" | "TOO_LONG" | "TOO_COMMON" | "PERSONAL";

export const PASSWORD_PROBLEM_MESSAGES: Record<PasswordProblem, string> = {
  TOO_SHORT: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  TOO_LONG: `Use at most ${PASSWORD_MAX_LENGTH} characters.`,
  TOO_COMMON: "This password is too common and easy to guess. Try a short phrase of a few words.",
  PERSONAL: "Do not use your email address or name as your password.",
};

/** Common words with the usual "make it longer" tricks removed: trailing digits and symbols, repeats. */
function variants(lower: string): string[] {
  const out = new Set<string>([lower]);
  const stripped = lower.replace(/[\d!@#$%^&*.?_\-+=~]+$/, "");
  if (stripped.length >= 4) out.add(stripped);
  const leading = lower.replace(/^[\d!@#$%^&*.?_\-+=~]+/, "");
  if (leading.length >= 4) out.add(leading);
  // "passwordpassword" -> "password"
  for (const half of [lower.slice(0, lower.length / 2)]) {
    if (lower.length % 2 === 0 && half + half === lower && half.length >= 4) out.add(half);
  }
  return [...out];
}

export function checkPassword(
  password: string,
  personal: { email?: string | null; name?: string | null } = {},
): PasswordProblem | null {
  // Count characters, not UTF-16 units.
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) return "TOO_SHORT";
  if (length > PASSWORD_MAX_LENGTH) return "TOO_LONG";
  const lower = password.normalize("NFKC").toLowerCase();
  if (/^(.)\1+$/.test(lower)) return "TOO_COMMON";
  const list = commonPasswords();
  if (variants(lower).some((v) => list.has(v))) return "TOO_COMMON";
  if (lower.includes("somatrix")) return "TOO_COMMON";

  const email = personal.email?.trim().toLowerCase();
  if (email) {
    const local = email.split("@")[0] ?? "";
    if (lower.includes(email) || (local.length >= 4 && lower.includes(local))) return "PERSONAL";
  }
  const name = personal.name?.trim().toLowerCase().replace(/\s+/g, "");
  if (name && name.length >= 4 && lower.replace(/\s+/g, "").includes(name)) return "PERSONAL";
  return null;
}
