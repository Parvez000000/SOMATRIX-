/**
 * Flags on a new request. They only alert staff; they never reject a request
 * and never promise anything to the customer. Pure, so they are unit tested.
 */
import { isExcludedServiceText, normaliseServiceText } from "@/server/services/serviceGuard";

/** Lowercase, Unicode-normalised, curly apostrophes made straight, spaces collapsed. */
function plain(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/\s+/g, " ").trim();
}

/**
 * possibleUrgent: any free text contains one of the configured keywords
 * (setting urgentKeywords, NEEDS CLINICAL REVIEW). Whole words only, so
 * "headache" does not match "head".
 */
export function mentionsUrgentKeyword(
  texts: readonly (string | null | undefined)[],
  keywords: readonly string[],
): boolean {
  const haystacks = texts.filter((t): t is string => Boolean(t)).map((t) => ` ${plain(t)} `);
  if (haystacks.length === 0) return false;
  return keywords
    .map((k) => plain(k))
    .filter((k) => k.length > 0)
    .some((k) => {
      const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u");
      return haystacks.some((h) => re.test(h));
    });
}

/**
 * serviceNotOffered: free text that asks for wet cupping (never offered), or
 * names a service SOMATRIX does not list at the moment (for example a service
 * with no approved practitioner yet). Spaces, hyphens and case are ignored.
 */
export function mentionsServiceNotOffered(
  texts: readonly (string | null | undefined)[],
  unlistedServiceNames: readonly string[],
): boolean {
  const present = texts.filter((t): t is string => Boolean(t));
  if (present.some((t) => isExcludedServiceText(t))) return true;
  const names = unlistedServiceNames.map(normaliseServiceText).filter((n) => n.length >= 4);
  return present.some((t) => {
    const n = normaliseServiceText(t);
    return names.some((name) => n.includes(name));
  });
}
