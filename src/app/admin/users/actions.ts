"use server";

/**
 * ADMIN-only staff management. Each action: CSRF check -> authenticate ->
 * authorize (`can`) -> validate (strict schema, unknown fields rejected) ->
 * act. The role field exists only here, and only an ADMIN can submit it.
 */
import { revalidatePath } from "next/cache";

import { echoFields, errorToFormState, formToObject } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import type { FormState } from "@/server/auth/formState";
import { requireRoleOr404 } from "@/server/auth/session";
import { changeUserRole, inviteStaff, setUserActive } from "@/server/repositories/staff";

export async function inviteStaffAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    await inviteStaff(actor, formToObject(form, ["email", "name", "role", "totpCode"]), ctx);
    revalidatePath("/admin/users");
    return {
      status: "ok",
      message: "Invitation sent. The link works once and expires in 48 hours.",
    };
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echoFields(form, ["name", "email", "role"]) };
  }
}

export async function changeRoleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    await changeUserRole(actor, formToObject(form, ["userId", "role", "totpCode"]), ctx);
    revalidatePath("/admin/users");
    return { status: "ok", message: "Role changed. They have been signed out everywhere." };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

export async function setActiveAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    const input = formToObject(form, ["userId", "active", "totpCode"]);
    await setUserActive(actor, input, ctx);
    revalidatePath("/admin/users");
    return {
      status: "ok",
      message:
        input.active === "true" ? "Account reactivated." : "Account deactivated and signed out.",
    };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}
