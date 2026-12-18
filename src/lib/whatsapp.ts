/**
 * Link for the "Any queries? WhatsApp us!" button: opens a chat with the
 * SOMATRIX WhatsApp number with a short greeting already typed, so the
 * customer only taps Send. Pure, so it can be unit tested.
 *
 * The greeting deliberately carries no health details. NEEDS CONFIRMATION
 * by the founders (docs/PLACEHOLDERS.md).
 */
import { indianMobile } from "./validation/common";

export const WHATSAPP_GREETING = "Hello SOMATRIX, I have a question about a home visit.";

/** The wa.me link, or undefined when the number is missing or not a valid Indian mobile. */
export function whatsappLink(
  number: string | undefined,
  message: string = WHATSAPP_GREETING,
): string | undefined {
  if (!number) return undefined;
  const parsed = indianMobile.safeParse(number);
  if (!parsed.success) return undefined;
  // wa.me wants the full international number as digits only (no + or spaces).
  const digits = parsed.data.slice(1);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
