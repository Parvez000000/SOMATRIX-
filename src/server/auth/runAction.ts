/**
 * Shared shape of a form server action: CSRF check -> authenticate (role)
 * -> the repository authorizes with `can` and validates strictly -> act.
 * Errors become safe form state with a request id.
 */
import "server-only";

import type { Role } from "@/generated/prisma/enums";
import type { UserActor } from "@/server/authz/actor";
import type { RequestContext } from "@/server/requestContext";

import { echoFields, errorToFormState, formToObject } from "./actionState";
import { getRequestContext } from "./context";
import { assertSameOrigin } from "./csrf";
import type { FormState } from "./formState";
import { requireRoleOr404 } from "./session";

export interface ActionSpec {
  roles: readonly Role[];
  /** Text fields the form may send. Anything else is rejected. */
  fields: readonly string[];
  /** Name of a single file field, if the form uploads one. */
  file?: string;
  /** Fields to put back in the form after an error. */
  echo?: readonly string[];
}

export async function runFormAction(
  form: FormData,
  spec: ActionSpec,
  act: (
    actor: UserActor,
    input: Record<string, string>,
    ctx: RequestContext,
    file: FormDataEntryValue | null,
  ) => Promise<string>,
): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(spec.roles);
    let file: FormDataEntryValue | null = null;
    let fields = form;
    if (spec.file) {
      const files = form.getAll(spec.file);
      if (files.length > 1) throw new Error("Too many files");
      file = files[0] ?? null;
      fields = new FormData();
      for (const [k, v] of form.entries()) if (k !== spec.file) fields.append(k, v);
    }
    const message = await act(actor, formToObject(fields, spec.fields), ctx, file);
    return { status: "ok", message };
  } catch (err) {
    const state = errorToFormState(err, ctx);
    return spec.echo ? { ...state, values: echoFields(form, spec.echo) } : state;
  }
}
