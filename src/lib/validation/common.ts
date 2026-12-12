/**
 * Shared Zod schemas for Indian mobile numbers and pin codes (CLAUDE.md
 * conventions).
 */
import { z } from "zod";

import { optionalPlain, requiredPlain } from "./text";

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

/**
 * Single-line sanitised text with a length limit; empty becomes undefined.
 * See ./text.ts for what sanitising does. Use the helpers there directly for
 * multi-line text and names.
 */
export const optionalText = (max: number) => optionalPlain(max);

export const requiredText = (max: number, label = "This field") => requiredPlain(max, label);

/**
 * An email address: NFC, trimmed, at most 254 characters, lower-cased. Zod's
 * email check refuses spaces, line breaks and control characters, so an
 * address can never carry extra email headers.
 */
export const emailAddress = z
  .string()
  .max(1024, { error: "Please enter a shorter email address." })
  .transform((v) => v.normalize("NFC").trim())
  .pipe(
    z
      .string()
      .max(254, { error: "Please enter a shorter email address." })
      .pipe(z.email({ error: "Enter a valid email address, like name@example.com." })),
  )
  .transform((v) => v.toLowerCase());
