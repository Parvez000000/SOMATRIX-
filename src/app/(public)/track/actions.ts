"use server";

/**
 * Guest tracking. Lookup: CSRF check -> rate limit (IP and reference) ->
 * reference AND mobile must match -> a 30-minute tracking grant cookie for
 * that one booking. The answer is identical for a wrong code, a wrong mobile
 * number or an unknown request.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { formatRupees } from "@/lib/utils/money";
import { errorToFormState } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import { echoFields, formToObject } from "@/server/auth/formData";
import type { FormState } from "@/server/auth/formState";
import { getActor } from "@/server/auth/session";
import {
  clearTrackingGrantCookie,
  readTrackingGrantCookie,
  setTrackingGrantCookie,
} from "@/server/auth/trackingCookie";
import {
  CHANGE_FORM_FIELDS,
  changeRequestSentMessage,
  toChangeRequestInput,
} from "@/server/bookings/changeForm";
import { lookUpBookingForTracking, requestBookingChange } from "@/server/services/bookingService";
import { leaveFeedback } from "@/server/services/customerVisitService";

import { FEEDBACK_THANKS, NOT_FOUND_MESSAGE } from "./messages";

export async function trackLookupAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  let reference = "";
  try {
    await assertSameOrigin();
    const input = formToObject(form, ["reference", "mobile", "botCheckToken"]);
    reference = (input.reference ?? "").slice(0, 40);
    const bookingId = await lookUpBookingForTracking(input.reference, input.mobile, {
      ipHash: ctx.ipHash,
      botCheckToken: input.botCheckToken,
    });
    if (!bookingId) {
      return { status: "error", message: NOT_FOUND_MESSAGE, values: { reference } };
    }
    await setTrackingGrantCookie(bookingId);
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: { reference } };
  }
  redirect("/track");
}

export async function changeWithGrantAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const input = formToObject(form, CHANGE_FORM_FIELDS);
    const actor = await getActor();
    const { chargePaise } = await requestBookingChange(
      actor,
      { grant: await readTrackingGrantCookie() },
      toChangeRequestInput(input),
      { ipHash: ctx.ipHash },
    );
    revalidatePath("/track");
    return {
      status: "ok",
      message: changeRequestSentMessage(chargePaise > 0 ? formatRupees(chargePaise) : null),
    };
  } catch (err) {
    const state = errorToFormState(err, ctx);
    if (state.message === "Not found.") {
      return {
        status: "error",
        message: "Your tracking session has ended. Please look up your request again.",
      };
    }
    return state;
  }
}

/** Part 9: feedback on a completed visit, by the holder of the tracking grant. */
export async function feedbackWithGrantAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const input = formToObject(form, ["rating", "comment"]);
    const actor = await getActor();
    await leaveFeedback(actor, { grant: await readTrackingGrantCookie() }, input, {
      ipHash: ctx.ipHash,
    });
    revalidatePath("/track");
    return { status: "ok", message: FEEDBACK_THANKS };
  } catch (err) {
    const state = errorToFormState(err, ctx);
    if (state.message === "Not found.") {
      return {
        status: "error",
        message: "Your tracking session has ended. Please look up your request again.",
      };
    }
    return { ...state, values: echoFields(form, ["rating", "comment"]) };
  }
}

export async function forgetTrackingAction(): Promise<void> {
  await assertSameOrigin();
  await clearTrackingGrantCookie();
  redirect("/track");
}
