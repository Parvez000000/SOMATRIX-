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

/** Stems that must never appear in a normalised service name or slug. */
const EXCLUDED_STEMS = ["wetcupping", "hijama"] as const; // "hijama" also covers "hijamah"

/**
 * Lowercase, Unicode-normalise, and drop whitespace, hyphens, underscores and
 * any other dash punctuation (en dash, non-breaking hyphen, ...) so that
 * "Wet – Cupping" and "wet_cupping" compare equal to "wetcupping".
 */
export function normaliseServiceText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_\p{Pd}­−]+/gu, "");
}

/** True when the text names an excluded service (wet cupping / hijama). */
export function isExcludedServiceText(text: string | null | undefined): boolean {
  if (!text) return false;
  const normalised = normaliseServiceText(text);
  return EXCLUDED_STEMS.some((stem) => normalised.includes(stem));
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
