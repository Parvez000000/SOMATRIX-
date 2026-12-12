"use server";

/**
 * A signed-in customer's cancellation or rescheduling request for their own
 * booking: CSRF -> CUSTOMER session -> ownership check and strict validation
 * in the booking service -> a ChangeRequest only (never a status change).
 */
import { revalidatePath } from "next/cache";

import { formatRupees } from "@/lib/utils/money";
import { errorToFormState } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import { echoFields, formToObject } from "@/server/auth/formData";
import type { FormState } from "@/server/auth/formState";
import { requireRoleOr404 } from "@/server/auth/session";
import {
  CHANGE_FORM_FIELDS,
  changeRequestSentMessage,
  toChangeRequestInput,
} from "@/server/bookings/changeForm";
import { requestBookingChange } from "@/server/services/bookingService";
import { leaveFeedback, sendAccountDataRequest } from "@/server/services/customerVisitService";

import { FEEDBACK_THANKS } from "../(public)/track/messages";

export async function customerChangeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["CUSTOMER"]);
    const { bookingId, ...rest } = formToObject(form, [...CHANGE_FORM_FIELDS, "bookingId"]);
    const { chargePaise } = await requestBookingChange(
      actor,
      { bookingId },
      toChangeRequestInput(rest),
      { ipHash: ctx.ipHash },
    );
    revalidatePath("/account/requests/[id]", "page");
    return {
      status: "ok",
      message: changeRequestSentMessage(chargePaise > 0 ? formatRupees(chargePaise) : null),
    };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

/** Part 9: feedback on one of the customer's own completed visits. */
export async function customerFeedbackAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { bookingId, ...input } = formToObject(form, ["bookingId", "rating", "comment"]);
    const { actor } = await requireRoleOr404(["CUSTOMER"]);
    await leaveFeedback(actor, { bookingId }, input, { ipHash: ctx.ipHash });
    revalidatePath("/account/requests/[id]", "page");
    return { status: "ok", message: FEEDBACK_THANKS };
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echoFields(form, ["rating", "comment"]) };
  }
}

/** Part 9: a privacy request about the customer's own account (copy, correction, deletion, stop contact). */
export async function accountDataRequestAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const input = formToObject(form, ["type", "details"]);
    const { actor } = await requireRoleOr404(["CUSTOMER"]);
    await sendAccountDataRequest(actor, input, { ipHash: ctx.ipHash });
    revalidatePath("/account/privacy");
    return { status: "ok", message: DATA_REQUEST_SENT };
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echoFields(form, ["type", "details"]) };
  }
}

const DATA_REQUEST_SENT =
  "Request sent. A SOMATRIX admin will look at it and contact you. We may ask you to confirm it is you before we act.";
