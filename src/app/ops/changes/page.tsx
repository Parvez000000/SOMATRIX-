import Link from "next/link";
import { Suspense } from "react";

import { Field } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { STATUS_LABELS, TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import { formatRupees } from "@/lib/utils/money";
import { formatDateLong, formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import { listChangeRequestInbox } from "@/server/repositories/changeRequests";

import { handleChangeRequestAction } from "../actions";

export default function ChangeRequestsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Inbox />
    </Suspense>
  );
}

const SLOTS = [
  { value: "", label: "Keep the customer's choice" },
  ...Object.entries(TIME_SLOT_LABELS).map(([value, label]) => ({ value, label })),
];

async function Inbox() {
  const { session, actor } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  const rows = await listChangeRequestInbox(actor);
  return (
    <StaffFrame
      session={session}
      title="Customer change requests"
      intro="Customers can only ask to cancel or reschedule. Applying a request changes the booking. A charge is recorded only when the customer asked after the visit was confirmed, as the rules say. Only an administrator can waive a charge."
    >
      {rows.length === 0 ? <p className="mt-6">No open requests.</p> : null}
      <ul className="mt-6 flex flex-col gap-5">
        {rows.map((r) => (
          <li key={r.id} className="rounded-lg border border-line bg-paper p-5">
            <p className="text-lg font-semibold">
              {r.type === "CANCEL" ? "Asked to cancel" : "Asked to reschedule"} ·{" "}
              <Link className="text-sage-700 underline" href={`/ops/requests/${r.bookingId}`}>
                {r.reference}
              </Link>
            </p>
            <p className="text-muted">
              Asked {formatIst(r.createdAt)}, when the booking was{" "}
              {STATUS_LABELS[r.statusAtRequest]}. It is now {STATUS_LABELS[r.bookingStatus]}.
            </p>
            {r.type === "RESCHEDULE" && r.requestedNewDate ? (
              <p className="mt-1">
                New time asked for: {formatDateLong(r.requestedNewDate)}
                {r.requestedNewTimeSlot
                  ? `, ${TIME_SLOT_LABELS[r.requestedNewTimeSlot].toLowerCase()}`
                  : ""}
              </p>
            ) : null}
            <p className="mt-1">
              {r.chargePaise > 0
                ? `Applying it records a pending charge of ${formatRupees(r.chargePaise)}.`
                : "No charge applies."}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-8">
              {r.canApply ? (
                <ActionForm
                  action={handleChangeRequestAction}
                  submitLabel={r.type === "CANCEL" ? "Apply cancellation" : "Apply new time"}
                  hidden={{ changeRequestId: r.id, decision: "APPLY" }}
                  confirm={
                    r.type === "CANCEL"
                      ? `The booking will be cancelled.${r.chargePaise > 0 ? ` A pending charge of ${formatRupees(r.chargePaise)} will be recorded.` : ""}`
                      : `The practitioner and arrival window will be cleared and the booking will need to be assigned again.${r.chargePaise > 0 ? ` A pending charge of ${formatRupees(r.chargePaise)} will be recorded.` : ""}`
                  }
                >
                  {r.type === "RESCHEDULE" ? (
                    <>
                      <Field
                        name="newDate"
                        label="Different date agreed with the customer"
                        type="date"
                        required={false}
                      />
                      <Select name="newTimeSlot" label="Time of day" options={SLOTS} />
                    </>
                  ) : null}
                </ActionForm>
              ) : (
                <p className="mt-4 text-warning">
                  This can no longer be applied. Reject it and tell the customer.
                </p>
              )}
              <ActionForm
                action={handleChangeRequestAction}
                submitLabel="Reject"
                secondary
                hidden={{ changeRequestId: r.id, decision: "REJECT" }}
                confirm="The booking stays as it is. Tell the customer why."
              />
            </div>
          </li>
        ))}
      </ul>
    </StaffFrame>
  );
}
