"use server";

/**
 * ADMIN-only management actions. Each: CSRF check -> authenticate as ADMIN
 * (404 for anyone else, a REPRESENTATIVE included) -> the repository
 * authorizes with `can` again, validates strictly and acts. Sensitive
 * changes (settings, charge waivers) need a fresh 2FA code.
 */
import { revalidatePath } from "next/cache";

import type { FormState } from "@/server/auth/formState";
import { runFormAction } from "@/server/auth/runAction";
import { rupeesToPaise } from "@/server/bookings/workflowInputs";
import {
  markContactMessageHandled,
  saveConcern,
  setDataRequestStatus,
} from "@/server/repositories/adminData";
import { waiveCharge } from "@/server/repositories/changeRequests";
import { anonymiseForDataRequest, applyContactWithdrawal } from "@/server/repositories/privacy";
import { createService, setServiceActive, updateService } from "@/server/repositories/services";
import { updateSettings } from "@/server/repositories/settings";

const ADMIN = ["ADMIN"] as const;

/** "" -> null, "1200" -> 120000 paise; anything else is passed on so the schema rejects it. */
function paiseOrNull(text: string | undefined): number | null | string {
  if (text === undefined || text.trim() === "") return null;
  return rupeesToPaise(text) ?? text;
}

function intOr(text: string | undefined): number | string | undefined {
  if (text === undefined || text.trim() === "") return undefined;
  return /^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : text;
}

const SERVICE_FIELDS = [
  "serviceId",
  "slug",
  "name",
  "description",
  "visibilityRule",
  "defaultDurationMinutes",
  "feeGuidanceMin",
  "feeGuidanceMax",
  "sortOrder",
] as const;

export async function saveServiceAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: ADMIN,
      fields: SERVICE_FIELDS,
      echo: ["slug", "name", "description", "feeGuidanceMin", "feeGuidanceMax"],
    },
    async (actor, input) => {
      const data = {
        slug: input.slug,
        name: input.name,
        description: input.description,
        visibilityRule: input.visibilityRule,
        defaultDurationMinutes: intOr(input.defaultDurationMinutes),
        feeGuidanceMinPaise: paiseOrNull(input.feeGuidanceMin),
        feeGuidanceMaxPaise: paiseOrNull(input.feeGuidanceMax),
        sortOrder: intOr(input.sortOrder) ?? 0,
      };
      if (input.serviceId) await updateService(actor, input.serviceId, data);
      else await createService(actor, data);
      revalidatePath("/admin/services");
      return input.serviceId
        ? "Service saved."
        : "Service created. It stays hidden until you publish it.";
    },
  );
}

export async function setServiceActiveAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["serviceId", "active"] },
    async (actor, input) => {
      await setServiceActive(actor, input.serviceId ?? "", input.active === "true");
      revalidatePath("/admin/services");
      return input.active === "true" ? "Service published." : "Service unpublished.";
    },
  );
}

export async function saveConcernAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: ADMIN,
      fields: ["concernId", "slug", "label", "defaultServiceId", "isActive", "sortOrder"],
      echo: ["slug", "label"],
    },
    async (actor, input, ctx) => {
      const data: Record<string, string> = { ...input };
      if (!data.concernId) delete data.concernId;
      await saveConcern(actor, data, ctx);
      revalidatePath("/admin/concerns");
      return "Concern saved.";
    },
  );
}

const SETTING_FIELDS = [
  "cancellationCharge",
  "rescheduleCharge",
  "chargeFromStatus",
  "visibilityHoursBefore",
  "visibilityHoursAfter",
  "travelBufferMinutes",
  "defaultVisitMinutes",
  "startVisitMinutesBefore",
  "startVisitHoursAfter",
  "completeVisitHoursAfter",
  "urgentKeywords",
  "retentionDaysSensitive",
  "totpCode",
] as const;

/** Rupees to paise, allowing 0 (a charge can be switched off). */
function chargePaise(text: string | undefined): number | string | undefined {
  if (text === undefined) return undefined;
  if (text.trim() === "0") return 0;
  return rupeesToPaise(text) ?? text;
}

export async function updateSettingsAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: SETTING_FIELDS },
    async (actor, input, ctx) => {
      await updateSettings(
        actor,
        {
          cancellationChargePaise: chargePaise(input.cancellationCharge),
          rescheduleChargePaise: chargePaise(input.rescheduleCharge),
          chargeFromStatus: input.chargeFromStatus,
          visibilityHoursBefore: intOr(input.visibilityHoursBefore),
          visibilityHoursAfter: intOr(input.visibilityHoursAfter),
          travelBufferMinutes: intOr(input.travelBufferMinutes),
          defaultVisitMinutes: intOr(input.defaultVisitMinutes),
          startVisitMinutesBefore: intOr(input.startVisitMinutesBefore),
          startVisitHoursAfter: intOr(input.startVisitHoursAfter),
          completeVisitHoursAfter: intOr(input.completeVisitHoursAfter),
          urgentKeywords: (input.urgentKeywords ?? "")
            .split(/\r?\n/)
            .map((k) => k.trim())
            .filter(Boolean),
          retentionDaysSensitive:
            (input.retentionDaysSensitive ?? "").trim() === ""
              ? null
              : intOr(input.retentionDaysSensitive),
          totpCode: input.totpCode,
        },
        ctx,
      );
      revalidatePath("/admin/settings");
      return "Settings saved. Each change is in the audit log.";
    },
  );
}

export async function waiveChargeAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["chargeId", "reason", "totpCode"] },
    async (actor, input, ctx) => {
      await waiveCharge(actor, input, ctx);
      revalidatePath("/admin/charges");
      return "Charge waived.";
    },
  );
}

export async function markContactHandledAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return runFormAction(form, { roles: ADMIN, fields: ["messageId"] }, async (actor, input, ctx) => {
    await markContactMessageHandled(actor, input, ctx);
    revalidatePath("/admin/messages");
    return "Marked as handled.";
  });
}

export async function setDataRequestStatusAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["dataRequestId", "status"] },
    async (actor, input, ctx) => {
      await setDataRequestStatus(actor, input, ctx);
      revalidatePath("/admin/data-requests");
      return "Status updated.";
    },
  );
}

/** Part 9: carry out a deletion request (anonymise). Needs a fresh 2FA code. */
export async function anonymiseDataRequestAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["dataRequestId", "totpCode"] },
    async (actor, input, ctx) => {
      const { bookings } = await anonymiseForDataRequest(actor, input, ctx);
      revalidatePath("/admin/data-requests");
      return `Done. ${bookings} request${bookings === 1 ? "" : "s"} anonymised; the request is marked completed.`;
    },
  );
}

/** Part 9: carry out a "stop contacting me" request (contact consent withdrawn). */
export async function withdrawContactAction(_prev: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["dataRequestId"] },
    async (actor, input, ctx) => {
      await applyContactWithdrawal(actor, input, ctx);
      revalidatePath("/admin/data-requests");
      return "Contact consent marked as withdrawn; the request is marked completed.";
    },
  );
}
