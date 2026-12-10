"use server";

/**
 * ADMIN-only coverage management. Each action: CSRF check -> authenticate
 * -> authorize (in the repository, via `can`) -> validate (strict) -> act.
 */
import { revalidatePath } from "next/cache";

import { MAX_BYTES } from "@/server/coverage/csvImport";
import { echoFields, errorToFormState, formToObject } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import type { FormState } from "@/server/auth/formState";
import { requireRoleOr404 } from "@/server/auth/session";
import {
  addCoverageArea,
  type CoverageImportPreviewDTO,
  importCoverageCsv,
  previewCoverageImport,
  setCoverageAreaActive,
} from "@/server/repositories/coverage";

import type { ImportState } from "./importState";

export async function addAreaAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    const area = await addCoverageArea(actor, formToObject(form, ["pinCode", "locality", "district"]));
    revalidatePath("/admin/coverage");
    return { status: "ok", message: `Pin code ${area.pinCode} is covered.` };
  } catch (err) {
    return {
      ...errorToFormState(err, ctx),
      values: echoFields(form, ["pinCode", "locality", "district"]),
    };
  }
}

export async function setAreaActiveAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    const input = formToObject(form, ["id", "active"]);
    await setCoverageAreaActive(actor, input);
    revalidatePath("/admin/coverage");
    return { status: "ok", message: input.active === "true" ? "Reactivated." : "Deactivated." };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

async function readCsv(form: FormData): Promise<string> {
  const file = form.get("file");
  if (file instanceof Blob && file.size > 0) {
    if (file.size > MAX_BYTES) return "\u0000too-large";
    return file.text();
  }
  const text = form.get("csv");
  return typeof text === "string" ? text : "";
}

function failed(state: FormState): ImportState {
  return { status: "error", message: state.message, requestId: state.requestId };
}

export async function previewImportAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    const csv = await readCsv(form);
    if (csv === "\u0000too-large") {
      return { status: "error", message: `The file is larger than ${MAX_BYTES / 1024} KB.` };
    }
    const preview: CoverageImportPreviewDTO = await previewCoverageImport(actor, csv);
    return { status: "preview", preview, csv };
  } catch (err) {
    return failed(errorToFormState(err, ctx));
  }
}

export async function confirmImportAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    const { csv } = formToObject(form, ["csv"]);
    const { counts } = await importCoverageCsv(actor, csv);
    revalidatePath("/admin/coverage");
    return {
      status: "done",
      message: `Saved. ${counts.NEW} new, ${counts.UPDATE} updated, ${counts.REACTIVATE} reactivated, ${counts.UNCHANGED} unchanged.`,
    };
  } catch (err) {
    return failed(errorToFormState(err, ctx));
  }
}
