/**
 * Plain-text input handling (Part 10). Every free-text field a person can
 * type goes through `sanitizeText` before it is length-checked, stored or
 * shown. Text is always stored and treated as plain text: it is never parsed
 * as HTML, Markdown or a template, and every place that shows it escapes it
 * for that output (React, PDF, CSV, copy-ready messages).
 *
 * What it does, in order:
 *  1. Unicode NFC, so the same visible text is always stored the same way.
 *     (NFC, not NFKC: NFKC would change what people typed, for example
 *     full-width digits or ligatures in names.)
 *  2. Line breaks: CRLF, CR, U+2028 and U+2029 become "\n". Single-line
 *     fields fold every line break and tab into one space.
 *  3. Removes control characters (C0 except "\n" and "\t", DEL, C1), the
 *     bidirectional overrides and isolates that can make text display in a
 *     different order from how it is stored ("Trojan Source"), and invisible
 *     zero-width characters. ZWJ and ZWNJ are kept: Devanagari and other
 *     Indian scripts need them.
 *  4. Collapses runs of spaces, trims each line and the whole text, and
 *     allows at most two blank lines in a row.
 *
 * Pure, so it is unit tested with the attack corpus (text.test.ts).
 */
import { z } from "zod";

// C0 controls except \t (09) and \n (0A); DEL; C1 controls.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
// Bidi embeddings/overrides (202A-202E), isolates (2066-2069), LRM/RLM/ALM marks.
const BIDI = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/g;
// Zero-width space, word joiner, invisible operators, BOM, soft hyphen, Mongolian vowel separator.
const INVISIBLE = /[\u200b\u2060-\u2064\ufeff\u00ad\u180e]/g;
// Unicode spaces other than the ordinary space become an ordinary space.
const ODD_SPACES = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g;

export interface SanitizeOptions {
  /** Keep line breaks (notes, messages, descriptions). Default false. */
  multiline?: boolean;
}

export function sanitizeText(input: string, opts: SanitizeOptions = {}): string {
  let s = input.normalize("NFC").replace(/\r\n?|[\u2028\u2029\u0085]/g, "\n");
  s = s.replace(CONTROL, "").replace(BIDI, "").replace(INVISIBLE, "").replace(ODD_SPACES, " ");
  if (!opts.multiline) {
    return s
      .replace(/[\n\t]+/g, " ")
      .replace(/ {2,}/g, " ")
      .trim();
  }
  return s
    .replace(/\t/g, " ")
    .split("\n")
    .map((line) => line.replace(/ {2,}/g, " ").trim())
    .join("\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

/** True when `sanitizeText` would leave the text as it is (used by tests and output guards). */
export function isCleanText(input: string, opts: SanitizeOptions = {}): boolean {
  return sanitizeText(input, opts) === input;
}

/**
 * Upper bound on raw input before sanitising, so a huge string is rejected
 * before any work is done on it. Generous enough that stripped characters
 * never push a valid value over.
 */
const rawLimit = (max: number) => Math.max(64, max * 4);

const tooLongMessage = (max: number) => `Please keep this under ${max} characters.`;

/** Sanitised plain text, at most `max` characters. May be empty. */
export const plainText = (max: number, opts: SanitizeOptions & { tooLong?: string } = {}) =>
  z
    .string()
    .max(rawLimit(max), { error: opts.tooLong ?? tooLongMessage(max) })
    .transform((v) => sanitizeText(v, opts))
    .pipe(z.string().max(max, { error: opts.tooLong ?? tooLongMessage(max) }));

/** Sanitised plain text that must not be empty. */
export const requiredPlain = (
  max: number,
  label = "This field",
  opts: SanitizeOptions & { tooLong?: string; min?: number; tooShort?: string } = {},
) =>
  plainText(max, opts).pipe(
    z.string().min(opts.min ?? 1, { error: opts.tooShort ?? `${label} is required.` }),
  );

/** Sanitised plain text; missing or empty becomes undefined. */
export const optionalPlain = (max: number, opts: SanitizeOptions & { tooLong?: string } = {}) =>
  plainText(max, opts)
    .optional()
    .transform((v) => (v === "" || v === undefined ? undefined : v));

/** Sanitised plain text; missing becomes "". */
export const plainTextOrEmpty = (max: number, opts: SanitizeOptions & { tooLong?: string } = {}) =>
  plainText(max, opts).optional().default("");

/**
 * Letters and combining marks in any script, spaces, and . ' ’ - only.
 * Must start with a letter. Digits, brackets, <, >, quotes, @, = and so on
 * are refused, which also keeps names out of formula and markup territory.
 */
export const PERSON_NAME = /^\p{L}[\p{L}\p{M} .'’-]*$/u;
export const PERSON_NAME_MESSAGE =
  "Please use letters, spaces, full stops, apostrophes or hyphens only.";

/** A person's name: sanitised, 1 to `max` characters, letters and a little punctuation. */
export const personName = (max: number, label = "Name") =>
  requiredPlain(max, label).pipe(z.string().regex(PERSON_NAME, { error: PERSON_NAME_MESSAGE }));

export const optionalPersonName = (max: number) =>
  optionalPlain(max).pipe(z.string().regex(PERSON_NAME, { error: PERSON_NAME_MESSAGE }).optional());

/**
 * A place name (locality, district): letters, digits, spaces and . , ' ’ ( ) / & -.
 * Delhi localities often have numbers ("Sector 62", "Phase 2").
 */
export const PLACE_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'’()/&-]*$/u;
export const PLACE_NAME_MESSAGE =
  "Please use letters, numbers, spaces and simple punctuation (. , ' ( ) / & -) only.";

export const placeName = (max: number, label = "This field") =>
  requiredPlain(max, label).pipe(z.string().regex(PLACE_NAME, { error: PLACE_NAME_MESSAGE }));
