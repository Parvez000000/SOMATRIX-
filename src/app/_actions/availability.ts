"use server";

/**
 * Availability actions, shared by the practitioner's own page, the
 * operations pages and the admin record page. The repository checks that a
 * practitioner only ever edits their own availability, and audit-logs every
 * change with who made it.
 */
import { revalidatePath } from "next/cache";

import type { FormState } from "@/server/auth/formState";
import { runFormAction } from "@/server/auth/runAction";
import {
  addAvailabilityException,
  addWeeklyRule,
  removeAvailabilityException,
  removeWeeklyRule,
} from "@/server/repositories/availability";

const ROLES = ["PRACTITIONER", "REPRESENTATIVE", "ADMIN"] as const;

function refresh(): void {
  revalidatePath("/practitioner/availability");
  revalidatePath("/ops/practitioners/[id]", "page");
  revalidatePath("/admin/practitioners/[id]", "page");
}

export async function addRuleAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: ROLES,
      fields: ["practitionerId", "weekday", "start", "end", "validFrom", "validUntil"],
      echo: ["weekday", "start", "end", "validFrom", "validUntil"],
    },
    async (a, input, ctx) => {
      await addWeeklyRule(a, input, ctx);
      refresh();
      return "Weekly time added.";
    },
  );
}

export async function removeRuleAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(form, { roles: ROLES, fields: ["id"] }, async (a, input, ctx) => {
    await removeWeeklyRule(a, input, ctx);
    refresh();
    return "Removed.";
  });
}

export async function addExceptionAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: ROLES,
      fields: ["practitionerId", "date", "kind", "start", "end"],
      echo: ["date", "kind", "start", "end"],
    },
    async (a, input, ctx) => {
      await addAvailabilityException(a, input, ctx);
      refresh();
      return "Date change added.";
    },
  );
}

export async function removeExceptionAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(form, { roles: ROLES, fields: ["id"] }, async (a, input, ctx) => {
    await removeAvailabilityException(a, input, ctx);
    refresh();
    return "Removed.";
  });
}
