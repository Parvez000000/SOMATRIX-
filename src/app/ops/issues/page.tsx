import Link from "next/link";
import { Suspense } from "react";

import { Field, TextArea } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { Flag, StaffFrame } from "@/components/staff/StaffFrame";
import { formatDateLong, formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import { ISSUE_KIND_LABELS } from "@/server/bookings/visitFlow";
import { listCredentialAlerts } from "@/server/repositories/practitioners";
import { listOpenStaffTasks, TASK_TYPE_LABELS } from "@/server/repositories/staffTasks";

import { createStaffTaskAction, markStaffTaskDoneAction } from "../actions";

export default function IssuesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Issues />
    </Suspense>
  );
}

async function Issues() {
  const { session, actor } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  const [tasks, alerts] = await Promise.all([
    listOpenStaffTasks(actor),
    listCredentialAlerts(actor),
  ]);
  return (
    <StaffFrame session={session} title="Issues and credentials">
      <section aria-labelledby="issues" className="mt-8">
        <h2 id="issues" className="text-2xl font-semibold">
          Open issues
        </h2>
        {tasks.length === 0 ? <p className="mt-3">No open issues.</p> : null}
        <ul className="mt-4 flex flex-col gap-4">
          {tasks.map((t) => (
            <li key={t.id} className="rounded-lg border border-line bg-paper p-4">
              <p className="font-semibold">
                {TASK_TYPE_LABELS[t.type]}
                {t.issueKind ? `: ${ISSUE_KIND_LABELS[t.issueKind]}` : null}
                {t.bookingId ? (
                  <>
                    {" · "}
                    <Link className="text-sage-700 underline" href={`/ops/requests/${t.bookingId}`}>
                      {t.bookingReference}
                    </Link>
                  </>
                ) : null}
              </p>
              <p className="text-muted">
                {formatIst(t.createdAt)}
                {t.raisedByName ? ` · raised by ${t.raisedByName}` : " · raised by the system"}
              </p>
              {t.issueKind === "SAFETY_CONCERN" ? (
                <p className="mt-2">
                  <Flag tone="error">Safety concern: contact the practitioner first</Flag>
                </p>
              ) : null}
              {t.note ? <p className="mt-2 whitespace-pre-line">{t.note}</p> : null}
              <ActionForm
                action={markStaffTaskDoneAction}
                submitLabel="Mark as done"
                secondary
                hidden={{ taskId: t.id }}
              />
            </li>
          ))}
        </ul>
        <details className="mt-6 rounded-lg border border-line bg-sand p-4">
          <summary className="min-h-11 cursor-pointer font-semibold text-sage-700">
            Add an issue
          </summary>
          <ActionForm action={createStaffTaskAction} submitLabel="Add issue">
            <Select
              name="type"
              label="Type"
              options={[
                { value: "PRACTITIONER_ISSUE", label: "Practitioner issue" },
                { value: "OTHER", label: "Other" },
              ]}
            />
            <Field
              name="bookingReference"
              label="Request reference"
              required={false}
              helper="For example SOM-ABCDE-FGHJK."
              autoComplete="off"
            />
            <TextArea
              name="note"
              label="What happened"
              maxLength={1000}
              helper="Keep it short. No medical records."
            />
          </ActionForm>
        </details>
      </section>

      <section aria-labelledby="creds" className="mt-12">
        <h2 id="creds" className="text-2xl font-semibold">
          Credentials expired or expiring within 30 days
        </h2>
        <p className="mt-2 text-muted">
          A practitioner with an expired required credential cannot be assigned.
        </p>
        {alerts.length === 0 ? <p className="mt-3">None.</p> : null}
        <ul className="mt-4 flex flex-col gap-2">
          {alerts.map((c) => (
            <li key={c.credentialId} className="border-b border-line pb-2">
              <strong>{c.practitionerName}</strong>: {c.title} · expires{" "}
              {formatDateLong(c.expiresAt)}{" "}
              {c.expiry === "EXPIRED" ? (
                <Flag tone="error">Expired</Flag>
              ) : (
                <Flag>Expiring soon</Flag>
              )}
              {c.isRequired ? null : <span className="text-muted"> (not required)</span>}
            </li>
          ))}
        </ul>
      </section>
    </StaffFrame>
  );
}
