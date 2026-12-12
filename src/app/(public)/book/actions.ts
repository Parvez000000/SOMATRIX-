"use server";

/**
 * The /book request form. One action handles every step: CSRF (same-origin)
 * check -> rate limit -> validate the step on the server -> next step, or on
 * the last step create the request through the booking service. Guests and
 * signed-in customers may both use it; an account is never required.
 */
import { errorToFormState, OUT_OF_COVERAGE_MESSAGE } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import { formToObject } from "@/server/auth/formData";
import { getActor } from "@/server/auth/session";
import { readTrackingGrantCookie, setTrackingGrantCookie } from "@/server/auth/trackingCookie";
import {
  ALL_FORM_FIELDS,
  cleanFormValues,
  type FormValues,
  parseNeed,
  STEP1_FIELDS,
  STEP2_FIELDS,
  toBookingRequestInput,
  toStep2Input,
  toStep3Input,
} from "@/server/bookings/requestForm";
import { step2Schema, step3Schema } from "@/server/bookings/requestSchema";
import { checkCoverage } from "@/server/repositories/coverage";
import { isPublicService } from "@/server/repositories/services";
import { enforceRateLimit } from "@/server/security/rateLimit";
import { createBookingRequest } from "@/server/services/bookingService";

import type { BookingFormState, BookingStep } from "./formState";

function fieldErrorsOf(
  issues: { path: PropertyKey[]; message: string }[],
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "_");
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/** Errors on step 1 fields are reported under the "need" radio group. */
function normaliseErrorKeys(errors: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(errors)) {
    const k = key === "serviceId" || key === "concernId" ? "need" : key;
    (out[k] ??= []).push(...messages);
  }
  return out;
}

/** The earliest step that has an error, so the customer lands where the problem is. */
function stepForErrors(errors: Record<string, string[]>, fallback: BookingStep): BookingStep {
  const keys = Object.keys(errors);
  if (keys.some((k) => (STEP1_FIELDS as readonly string[]).includes(k))) return 1;
  if (keys.some((k) => (STEP2_FIELDS as readonly string[]).includes(k))) return 2;
  return fallback;
}

const CHOOSE_ONE = "Please choose one option, or choose “Not sure, help me choose”.";

export async function bookingStepAction(
  prev: BookingFormState,
  form: FormData,
): Promise<BookingFormState> {
  const ctx = await getRequestContext();
  let values: FormValues = prev.values;
  let step: BookingStep = prev.step;
  try {
    await assertSameOrigin();
    const raw = formToObject(form, ALL_FORM_FIELDS);
    values = cleanFormValues(raw);
    step = raw.step === "3" ? 3 : raw.step === "2" ? 2 : 1;
    const seq = prev.seq + 1;

    if (raw.intent === "back") {
      return { step: step === 3 ? 2 : 1, values, seq };
    }

    await enforceRateLimit("bookingStep", ctx.ipHash);

    if (step === 1) {
      const need = parseNeed(values.need);
      if (need === "missing" || need === "invalid") {
        return { step: 1, values, seq, fieldErrors: { need: [CHOOSE_ONE] } };
      }
      if (need.serviceId && !(await isPublicService(need.serviceId))) {
        return {
          step: 1,
          values,
          seq,
          fieldErrors: { need: ["This service is not available. Please choose another option."] },
        };
      }
      return { step: 2, values, seq };
    }

    if (step === 2) {
      const parsed = step2Schema(new Date()).safeParse(toStep2Input(values));
      if (!parsed.success) {
        return { step: 2, values, seq, fieldErrors: fieldErrorsOf(parsed.error.issues) };
      }
      const coverage = await checkCoverage(parsed.data.pinCode);
      if (!coverage.covered) {
        return {
          step: 2,
          values,
          seq,
          notCovered: true,
          fieldErrors: { pinCode: [OUT_OF_COVERAGE_MESSAGE] },
        };
      }
      return { step: 3, values, seq };
    }

    // Step 3: check this step's fields, then send the whole request.
    const parsed = step3Schema.safeParse(toStep3Input(values));
    if (!parsed.success) {
      return { step: 3, values, seq, fieldErrors: fieldErrorsOf(parsed.error.issues) };
    }
    const input = toBookingRequestInput(values);
    if (!input) return { step: 1, values, seq, fieldErrors: { need: [CHOOSE_ONE] } };

    const actor = await getActor();
    if (actor.kind === "user" && actor.role !== "CUSTOMER") {
      return {
        step: 3,
        values,
        seq,
        message:
          "Staff accounts cannot send a customer request. Please sign out first, or record the request in the operations panel.",
      };
    }
    const created = await createBookingRequest(actor, input, {
      ipHash: ctx.ipHash,
      botCheckToken: raw.botCheckToken,
      followUpOf: raw.followUpOf || undefined,
      grant: await readTrackingGrantCookie(),
    });
    await setTrackingGrantCookie(created.bookingId);
    // Return an empty form (not a redirect): Next.js keeps visited pages in
    // memory, so a redirect would leave the filled-in form behind for the
    // next person using this phone. The browser then opens /book/received.
    return { step: 1, values: {}, seq, sent: true };
  } catch (err) {
    const state = errorToFormState(err, ctx);
    const fieldErrors = normaliseErrorKeys(state.fieldErrors ?? {});
    return {
      step: stepForErrors(fieldErrors, step),
      values,
      seq: prev.seq + 1,
      fieldErrors,
      notCovered: Boolean(fieldErrors.pinCode?.includes(OUT_OF_COVERAGE_MESSAGE)),
      message: state.message,
      requestId: state.requestId,
    };
  }
}
