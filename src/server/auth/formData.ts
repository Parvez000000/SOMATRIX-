import { z } from "zod";

import { ValidationError } from "@/server/errors";

/**
 * FormData to a plain object of strings for a strict Zod schema. React's
 * internal `$ACTION` fields are dropped; any other unexpected field (for
 * example a smuggled "role") is rejected, as are files and repeated fields.
 */
export function formToObject(form: FormData, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const unknown: string[] = [];
  for (const [key, value] of form.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (!keys.includes(key) || typeof value !== "string" || key in out) {
      unknown.push(key);
      continue;
    }
    out[key] = value;
  }
  if (unknown.length > 0) {
    throw new ValidationError(
      new z.ZodError([
        {
          code: "unrecognized_keys",
          keys: unknown,
          path: [],
          message: "Unexpected form fields.",
          input: undefined,
        },
      ]),
    );
  }
  return out;
}

/** Non-secret fields to echo back after an error, so people do not retype them. */
export function echoFields(form: FormData, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const v = form.get(key);
    if (typeof v === "string") out[key] = v.slice(0, 300);
  }
  return out;
}
