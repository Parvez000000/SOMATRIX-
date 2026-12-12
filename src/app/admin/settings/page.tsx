import { Suspense } from "react";

import { Field, TextArea } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { requireRoleOr404 } from "@/server/auth/session";
import { getSettingsForAdmin } from "@/server/repositories/settings";

import { updateSettingsAction } from "../actions";

export default function SettingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SettingsForm />
    </Suspense>
  );
}

async function SettingsForm() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const s = await getSettingsForAdmin(actor);
  return (
    <StaffFrame
      session={session}
      title="Settings"
      intro="Charge amounts and rules are NEEDS CONFIRMATION by the founders. Saving needs a fresh code from your authenticator app, and every change is written to the audit log."
    >
      <ActionForm action={updateSettingsAction} submitLabel="Save settings">
        <fieldset className="flex flex-col gap-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-lg font-semibold">Charges (NEEDS CONFIRMATION)</legend>
          <Field
            name="cancellationCharge"
            label="Cancellation charge (rupees)"
            inputMode="numeric"
            defaultValue={String(s.cancellationChargePaise / 100)}
          />
          <Field
            name="rescheduleCharge"
            label="Rescheduling charge (rupees)"
            inputMode="numeric"
            defaultValue={String(s.rescheduleChargePaise / 100)}
          />
          <Select
            name="chargeFromStatus"
            label="Charges apply when the customer asks at or after"
            options={[
              { value: "CONFIRMED", label: "Confirmed" },
              { value: "VISIT_IN_PROGRESS", label: "Visit in progress" },
            ]}
            defaultValue={s.chargeFromStatus}
          />
        </fieldset>
        <fieldset className="flex flex-col gap-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-lg font-semibold">Practitioner visibility window</legend>
          <Field
            name="visibilityHoursBefore"
            label="Hours before the arrival window"
            inputMode="numeric"
            defaultValue={String(s.visibilityHoursBefore)}
            helper="0 to 72."
          />
          <Field
            name="visibilityHoursAfter"
            label="Hours after the visit"
            inputMode="numeric"
            defaultValue={String(s.visibilityHoursAfter)}
            helper="0 to 72."
          />
        </fieldset>
        <fieldset className="flex flex-col gap-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-lg font-semibold">Scheduling</legend>
          <Field
            name="travelBufferMinutes"
            label="Travel buffer between visits (minutes)"
            inputMode="numeric"
            defaultValue={String(s.travelBufferMinutes)}
          />
          <Field
            name="defaultVisitMinutes"
            label="Default visit length (minutes)"
            inputMode="numeric"
            defaultValue={String(s.defaultVisitMinutes)}
          />
        </fieldset>
        <fieldset className="flex flex-col gap-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-lg font-semibold">Starting and completing visits</legend>
          <Field
            name="startVisitMinutesBefore"
            label="Practitioners can start a visit this many minutes before the arrival window"
            inputMode="numeric"
            defaultValue={String(s.startVisitMinutesBefore)}
            helper="0 to 240."
          />
          <Field
            name="startVisitHoursAfter"
            label="... and until this many hours after the window ends"
            inputMode="numeric"
            defaultValue={String(s.startVisitHoursAfter)}
            helper="0 to 24."
          />
          <Field
            name="completeVisitHoursAfter"
            label="A started visit can be completed until this many hours after the window ends"
            inputMode="numeric"
            defaultValue={String(s.completeVisitHoursAfter)}
            helper="1 to 72. After that, the practitioner raises an issue and operations follow up."
          />
        </fieldset>
        <TextArea
          name="urgentKeywords"
          label="Urgent keywords (one per line)"
          defaultValue={s.urgentKeywords.join("\n")}
          helper="NEEDS CLINICAL REVIEW. A request mentioning one is flagged as possibly urgent for staff. It is never rejected."
        />
        <fieldset className="flex flex-col gap-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-lg font-semibold">
            Data retention (NEEDS LEGAL REVIEW)
          </legend>
          <Field
            name="retentionDaysSensitive"
            label="Erase sensitive details this many days after a visit is completed or cancelled"
            inputMode="numeric"
            defaultValue={s.retentionDaysSensitive === null ? "" : String(s.retentionDaysSensitive)}
            helper="Leave empty to keep them (the daily job then does nothing). 30 to 3650. Erased: address, landmark, access instructions, health text and notes. The reference, dates, service, fee, payment and charges are kept. Set this only on legal advice."
          />
        </fieldset>
        <Field
          name="totpCode"
          label="Your 6-digit code"
          autoComplete="one-time-code"
          inputMode="numeric"
        />
      </ActionForm>
    </StaffFrame>
  );
}
