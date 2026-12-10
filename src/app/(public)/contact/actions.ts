"use server";

/**
 * Contact form. CSRF (same-origin) check -> rate limit -> validate -> save.
 * Guests are allowed, so there is no authentication step. Turnstile and the
 * real rate limit arrive in Part 11.
 */
import { errorToFormState, formToObject } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import type { FormState } from "@/server/auth/formState";
import { GUEST } from "@/server/authz/actor";
import { CONTACT_MESSAGE_MAX, createContactMessage } from "@/server/repositories/contact";
import { enforceRateLimit } from "@/server/security/rateLimit";

const FIELDS = ["name", "mobile", "email", "message", "website"] as const;
/** Hidden from people; bots tend to fill it in. */
const HONEYPOT_FIELD = "website";

const SENT =
  "Thank you. Your message has reached the SOMATRIX team. We will reply by phone or email.";

function echo(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ["name", "mobile", "email", "message"]) {
    const v = form.get(key);
    if (typeof v === "string") out[key] = v.slice(0, key === "message" ? CONTACT_MESSAGE_MAX : 254);
  }
  return out;
}

export async function sendContactMessageAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    await enforceRateLimit("contactMessage", ctx.ipHash);
    const { website, ...input } = formToObject(form, FIELDS);
    // A filled honeypot looks like success to the sender but nothing is saved.
    if (website && HONEYPOT_FIELD) return { status: "ok", message: SENT };
    await createContactMessage(GUEST, input);
    return { status: "ok", message: SENT };
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echo(form) };
  }
}
