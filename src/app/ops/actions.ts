"use server";

/**
 * Operations panel actions (REPRESENTATIVE and ADMIN). Each one: CSRF check
 * -> authenticate (role, 404 otherwise) -> the repository authorizes with
 * `can`, validates strictly and acts. Never trusts a status, price, id or
 * consent flag from the form: the repository reads them from the database.
 */
import { revalidatePath } from "next/cache";

import { errorToFormState } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import { formToObject } from "@/server/auth/formData";
import type { FormState } from "@/server/auth/formState";
import { runFormAction } from "@/server/auth/runAction";
import { requireRoleOr404 } from "@/server/auth/session";
import {
  performWorkflowAction,
  revealBookingContact,
  type RevealedContactDTO,
} from "@/server/repositories/bookingOps";
import { handleChangeRequest } from "@/server/repositories/changeRequests";
import { logMessageSent } from "@/server/repositories/opsMessages";
import { createStaffTask, markStaffTaskDone } from "@/server/repositories/staffTasks";
import { type AdminVisitNoteDTO, listVisitNotesForAdmin } from "@/server/repositories/visits";

const OPS = ["REPRESENTATIVE", "ADMIN"] as const;

/** Every field any workflow form may send. The repository's strict schema decides per action. */
const WORKFLOW_FIELDS = [
  "bookingId",
  "action",
  "note",
  "channel",
  "direction",
  "serviceId",
  "confirmed",
  "feeRupees",
  "practitionerId",
  "windowDate",
  "windowStart",
  "windowEnd",
  "availabilityOverride",
  "newDate",
  "newTimeSlot",
  "reason",
] as const;

/** Empty optional fields are left out, so "not given" never reaches the schema as "". */
function withoutBlanks(input: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== ""));
}

export async function workflowAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: OPS,
      fields: WORKFLOW_FIELDS,
      echo: ["note", "feeRupees", "windowDate", "windowStart", "windowEnd", "newDate"],
    },
    async (actor, input, ctx) => {
      const { bookingId, ...rest } = withoutBlanks(input);
      const res = await performWorkflowAction(actor, bookingId, rest, ctx);
      revalidatePath("/ops");
      return res.message;
    },
  );
}

export interface RevealState {
  status: "idle" | "ok" | "error";
  message?: string;
  requestId?: string;
  contact?: RevealedContactDTO;
}

/** Reveals the address or mobile number. Each press is a POST and writes its own audit entry. */
export async function revealContactAction(
  _prev: RevealState,
  form: FormData,
): Promise<RevealState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(OPS);
    const contact = await revealBookingContact(
      actor,
      formToObject(form, ["bookingId", "field"]),
      ctx,
    );
    return { status: "ok", contact };
  } catch (err) {
    const s = errorToFormState(err, ctx);
    return { status: "error", message: s.message, requestId: s.requestId };
  }
}

export async function handleChangeRequestAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return runFormAction(
    form,
    { roles: OPS, fields: ["changeRequestId", "decision", "newDate", "newTimeSlot", "note"] },
    async (actor, input, ctx) => {
      const res = await handleChangeRequest(actor, withoutBlanks(input), ctx);
      revalidatePath("/ops");
      return res.message;
    },
  );
}

export async function logMessageSentAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: OPS, fields: ["bookingId", "template", "channel"] },
    async (actor, input) => {
      await logMessageSent(actor, input);
      revalidatePath("/ops");
      return "Logged as sent.";
    },
  );
}

export async function createStaffTaskAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: OPS,
      fields: ["type", "bookingReference", "note"],
      echo: ["bookingReference", "note"],
    },
    async (actor, input, ctx) => {
      await createStaffTask(actor, input, ctx);
      revalidatePath("/ops/issues");
      return "Issue added.";
    },
  );
}

export async function markStaffTaskDoneAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return runFormAction(form, { roles: OPS, fields: ["taskId"] }, async (actor, input, ctx) => {
    await markStaffTaskDone(actor, input, ctx);
    revalidatePath("/ops/issues");
    return "Marked as done.";
  });
}

export interface VisitNotesState {
  status: "idle" | "ok" | "error";
  message?: string;
  requestId?: string;
  notes?: AdminVisitNoteDTO[];
}

/**
 * ADMIN only, and only when VISIT_NOTES_ENABLED is on. Each press is a POST
 * that writes `booking.view_visit_notes` to the audit log.
 */
export async function revealVisitNotesAction(
  _prev: VisitNotesState,
  form: FormData,
): Promise<VisitNotesState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { actor } = await requireRoleOr404(["ADMIN"]);
    const notes = await listVisitNotesForAdmin(actor, formToObject(form, ["bookingId"]), ctx);
    return { status: "ok", notes };
  } catch (err) {
    const s = errorToFormState(err, ctx);
    return { status: "error", message: s.message, requestId: s.requestId };
  }
}
