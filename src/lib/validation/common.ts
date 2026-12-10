/**
 * Shared Zod schemas for Indian mobile numbers and pin codes (CLAUDE.md
 * conventions).
 */
import { z } from "zod";

/** Accepts 10 digits starting 6-9, optionally with +91 / 91 / 0 and spaces or hyphens. Outputs E.164. */
export const indianMobile = z
  .string()
  .trim()
  .max(20)
  .transform((v) => v.replace(/[\s-]/g, ""))
  .transform((v) => v.replace(/^(\+91|91|0)(?=\d{10}$)/, ""))
  .refine((v) => /^[6-9]\d{9}$/.test(v), {
    error: "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.",
  })
  .transform((v) => `+91${v}`);

export const pinCode = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, { error: "Enter a 6-digit pin code." });

/** Trimmed text with a length limit; empty becomes undefined. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Please keep this under ${max} characters.` })
    .optional()
    .transform((v) => (v === "" ? undefined : v));

export const requiredText = (max: number, label = "This field") =>
  z
    .string()
    .trim()
    .min(1, { error: `${label} is required.` })
    .max(max, { error: `Please keep this under ${max} characters.` });
