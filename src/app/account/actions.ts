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
import { formToObject } from "@/server/auth/formData";
import type { FormState } from "@/server/auth/formState";
import { requireRoleOr404 } from "@/server/auth/session";
import {
  CHANGE_FORM_FIELDS,
  changeRequestSentMessage,
  toChangeRequestInput,
} from "@/server/bookings/changeForm";
import { requestBookingChange } from "@/server/services/bookingService";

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
