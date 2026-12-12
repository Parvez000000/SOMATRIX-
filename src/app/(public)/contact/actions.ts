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
import { getActor } from "@/server/auth/session";
import { enforceBotCheck } from "@/lib/providers/botCheck";
import { enforceRateLimit } from "@/server/security/rateLimit";
import { sendGuestDataRequest } from "@/server/services/customerVisitService";

const FIELDS = ["name", "mobile", "email", "message", "website", "botCheckToken"] as const;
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
    const { website, botCheckToken, ...input } = formToObject(form, FIELDS);
    await enforceBotCheck(botCheckToken, "contact");
    // A filled honeypot looks like success to the sender but nothing is saved.
    if (website && HONEYPOT_FIELD) return { status: "ok", message: SENT };
    await createContactMessage(GUEST, input);
    return { status: "ok", message: SENT };
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echo(form) };
  }
}

const DATA_REQUEST_SENT =
  "Request sent. A SOMATRIX admin will look at it and contact you on the mobile number of that request. We may ask you to confirm it is you before we act.";

/**
 * Part 9: a privacy request from someone without an account. CSRF check ->
 * the privacy service rate-limits and checks the reference AND mobile
 * number like tracking does -> a DataRequest for ADMIN.
 */
export async function guestDataRequestAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const input = formToObject(form, ["reference", "mobile", "type", "details"]);
    await sendGuestDataRequest(await getActor(), input, { ipHash: ctx.ipHash });
    return { status: "ok", message: DATA_REQUEST_SENT };
  } catch (err) {
    const values: Record<string, string> = {};
    for (const key of ["reference", "type", "details"]) {
      const v = form.get(key);
      if (typeof v === "string") values[key] = v.slice(0, 1000);
    }
    return { ...errorToFormState(err, ctx), values };
  }
}
