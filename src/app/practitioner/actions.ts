"use server";

/**
 * Practitioner portal actions (Part 8). Each one: CSRF check -> authenticate
 * (PRACTITIONER, 404 otherwise) -> the repository finds the practitioner's
 * own profile, loads the booking only if it is assigned to them, authorizes
 * with `can`, validates strictly and acts. The booking id in the form is only
 * a pointer: nothing about the booking's status, fee or assignment is taken
 * from the form.
 */
import { revalidatePath } from "next/cache";

import type { FormState } from "@/server/auth/formState";
import { runFormAction } from "@/server/auth/runAction";
import {
  addVisitNote,
  completeVisit,
  raiseVisitIssue,
  startVisit,
} from "@/server/repositories/visits";

const ROLES = ["PRACTITIONER"] as const;

/** Empty optional fields are left out, so "not given" never reaches the schema as "". */
function withoutBlanks(input: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== ""));
}

function refresh(): void {
  revalidatePath("/practitioner");
  revalidatePath("/practitioner/visits/[id]", "page");
}

export async function startVisitAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ROLES, fields: ["bookingId", "suitabilityConfirmed"] },
    async (actor, input, ctx) => {
      const { bookingId, ...rest } = withoutBlanks(input);
      const res = await startVisit(actor, bookingId, rest, ctx);
      refresh();
      return res.message;
    },
  );
}

const COMPLETE_FIELDS = [
  "bookingId",
  "outcome",
  "reason",
  "deliveredServiceId",
  "paymentCollected",
  "amountRupees",
  "method",
  "collectedAt",
  "paymentNote",
  "noPaymentReason",
  "visitNote",
] as const;

export async function completeVisitAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: ROLES,
      fields: COMPLETE_FIELDS,
      echo: COMPLETE_FIELDS.filter((f) => f !== "bookingId"),
    },
    async (actor, input, ctx) => {
      const { bookingId, ...rest } = withoutBlanks(input);
      const res = await completeVisit(actor, bookingId, rest, ctx);
      refresh();
      return res.message;
    },
  );
}

export async function raiseIssueAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ROLES, fields: ["bookingId", "kind", "note"], echo: ["kind", "note"] },
    async (actor, input, ctx) => {
      const { bookingId, ...rest } = withoutBlanks(input);
      const res = await raiseVisitIssue(actor, bookingId, rest, ctx);
      refresh();
      return res.message;
    },
  );
}

export async function addVisitNoteAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ROLES, fields: ["bookingId", "note"], echo: ["note"] },
    async (actor, input, ctx) => {
      const { bookingId, ...rest } = withoutBlanks(input);
      const res = await addVisitNote(actor, bookingId, rest, ctx);
      refresh();
      return res.message;
    },
  );
}
