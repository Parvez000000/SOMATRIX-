/**
 * Wet cupping (hijama) guard. CLAUDE.md "Hard rules".
 *
 * Wet cupping is NOT part of the MVP. Any service whose name or slug matches
 * wet cupping, wet-cupping, hijama or hijamah (case-insensitive, ignoring
 * spaces, hyphens and underscores) must never be created, updated, activated,
 * published or booked. This check is in code on purpose: there is no setting
 * or admin switch that turns it off. A database CHECK constraint repeats it.
 *
 * Dry cupping is allowed.
 *
 * launch-content-allow-file: forbidden-term (this module exists to block the term)
 */

/**
 * Lowercase, Unicode-normalise, and drop whitespace, hyphens, underscores and
 * any other dash punctuation (en dash, non-breaking hyphen, ...) so that
 * "Wet – Cupping" and "wet_cupping" compare equal to "wetcupping". Also used
 * to compare unlisted service names in free text (src/server/bookings/flags.ts).
 */
export function normaliseServiceText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_\p{Pd}\u00ad\u2212]+/gu, "");
}

/*
 * Part 14 (security audit, finding F-01): the first version only ignored
 * spaces, hyphens and underscores, so "Wet.Cupping", "Wet/Cupping",
 * "Cupping (wet)", "Wet and dry cupping", a zero-width joiner inside the word,
 * or Cyrillic look-alike letters ("Wеt cupping" with a Cyrillic "е") all got
 * through. The check now folds the text much harder before matching.
 */

/** Look-alike letters from other scripts, and digits used as letters, mapped to Latin. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  // Cyrillic
  а: "a",
  в: "b",
  е: "e",
  ё: "e",
  і: "i",
  ї: "i",
  ј: "j",
  к: "k",
  м: "m",
  н: "h",
  о: "o",
  р: "p",
  с: "c",
  т: "t",
  у: "y",
  х: "x",
  ѕ: "s",
  һ: "h",
  ԁ: "d",
  ԛ: "q",
  ԝ: "w",
  ա: "w",
  ս: "u",
  ո: "n", // Armenian
  // Greek
  α: "a",
  β: "b",
  ε: "e",
  η: "n",
  ι: "i",
  κ: "k",
  μ: "u",
  ν: "v",
  ο: "o",
  ρ: "p",
  τ: "t",
  υ: "u",
  ω: "w",
  χ: "x",
  ϲ: "c",
  ϳ: "j",
  // Latin letters that NFKD does not reduce
  ı: "i",
  ȷ: "j",
  ɑ: "a",
  ɡ: "g",
  ł: "l",
  ø: "o",
  đ: "d",
  ħ: "h",
  ŵ: "w",
  // Digits and symbols used as letters
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
};

/**
 * Latin skeleton: compatibility-decompose, drop accents, map look-alikes and
 * digits to Latin letters, then keep only a-z. Every space, punctuation mark,
 * symbol, invisible or joiner character disappears.
 */
function latinSkeleton(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFKD").toLowerCase()) {
    if (/\p{M}/u.test(ch)) continue;
    const mapped = LOOKALIKES[ch] ?? ch;
    if (/^[a-z]$/.test(mapped)) out += mapped;
  }
  return out;
}

/** Letters and marks of any script (so Arabic and Devanagari words survive), nothing else. */
function scriptSkeleton(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\u093c/g, "") // Devanagari nukta: "हिज़ामा" and "हिजामा" are the same word
    .replace(/[^\p{L}\p{M}]+/gu, "");
}

/**
 * What must never be offered, on the Latin skeleton: "wet" shortly before
 * "cup" ("wet cupping", "wet and dry cupping"), "cup" shortly before "wet"
 * ("cupping (wet)"), and hijama with its common spellings (hijama, hijamah,
 * hijjama, hiyama). "Hi, jammed my knee" is not matched.
 */
const EXCLUDED_LATIN = /wet[a-z]{0,10}cup|cup[a-z]{0,12}wet|hi[jy]{1,2}a{1,2}m+a/;
/** Hijama in Arabic and Urdu script (حجامة, حجامہ) and in Devanagari (हिजामा). */
const EXCLUDED_SCRIPT = /حجام|हिजाम/u;

/** True when the text names an excluded service (wet cupping / hijama). */
export function isExcludedServiceText(text: string | null | undefined): boolean {
  if (!text) return false;
  const bounded = text.slice(0, 5000);
  return (
    EXCLUDED_LATIN.test(latinSkeleton(bounded)) || EXCLUDED_SCRIPT.test(scriptSkeleton(bounded))
  );
}

export class ExcludedServiceError extends Error {
  readonly code = "SERVICE_NOT_OFFERED";
  constructor() {
    super("This service is not offered by SOMATRIX.");
    this.name = "ExcludedServiceError";
  }
}

/**
 * Throw unless the service is allowed. Call on every create, update, activate
 * and publish path for Service, and before a booking references a service.
 */
export function assertServiceAllowed(service: { name: string; slug: string }): void {
  if (isExcludedServiceText(service.name) || isExcludedServiceText(service.slug)) {
    throw new ExcludedServiceError();
  }
}

/**
 * For free text typed by a customer (concern description and so on). Returns
 * true when the request must be flagged "service not offered" for the
 * representative. It never blocks the request and never promises the service.
 */
export function mentionsExcludedService(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => isExcludedServiceText(t));
}
