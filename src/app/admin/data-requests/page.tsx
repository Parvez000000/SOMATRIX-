import { Suspense } from "react";

import { Field } from "@/components/forms/Form";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { formatIst } from "@/lib/utils/time";
import { getRequestContext } from "@/server/auth/context";
import { requireRoleOr404 } from "@/server/auth/session";
import { listDataRequests } from "@/server/repositories/adminData";

import {
  anonymiseDataRequestAction,
  setDataRequestStatusAction,
  withdrawContactAction,
} from "../actions";

const TYPE = {
  EXPORT: "Copy of their data",
  DELETE: "Delete their data",
  CORRECTION: "Correct their data",
  WITHDRAW_CONTACT: "Stop contacting them",
} as const;
const STATUS = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
} as const;

const HOW_TO = {
  EXPORT:
    "Signed-in customers can download their own data from their account. For guests, prepare a copy and send it to the mobile number on the request after calling them.",
  CORRECTION:
    "Call the customer to confirm, correct the details in the operations panel, then mark this completed.",
  DELETE:
    "Anonymising removes names, the mobile number, the address, health text, feedback comments and staff notes. The reference, dates, service, fee, payments, charges, consent records and history are kept because the business must keep them (NEEDS LEGAL REVIEW). Open requests must be finished or cancelled first.",
  WITHDRAW_CONTACT:
    "Marks their consent to be contacted as withdrawn. Tell operations not to call them about anything new.",
} as const;

export default function DataRequestsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <DataRequests />
    </Suspense>
  );
}

async function DataRequests() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const rows = await listDataRequests(actor, await getRequestContext());
  return (
    <StaffFrame
      session={session}
      title="Data requests"
      intro="Customers send these from their account (Your privacy) or, without an account, from the contact page with a reference and mobile number. Viewing this list is recorded in the audit log."
    >
      {rows.length === 0 ? <p className="mt-6">No data requests.</p> : null}
      <ul className="mt-6 flex flex-col gap-4">
        {rows.map((d) => {
          const active = d.status === "OPEN" || d.status === "IN_PROGRESS";
          return (
            <li key={d.id} className="rounded-lg border border-line bg-paper p-5">
              <p className="text-lg font-semibold">
                {TYPE[d.type]} · {STATUS[d.status]}
              </p>
              <p className="text-muted">
                Received {formatIst(d.createdAt)} · {d.requesterReference}
                {d.bookingReference ? ` · Request ${d.bookingReference}` : ""}
                {d.accountEmail ? ` · Account ${d.accountEmail}` : ""}
              </p>
              {d.details ? <p className="mt-2 whitespace-pre-line">{d.details}</p> : null}
              {active ? (
                <p className="mt-2 max-w-prose text-sm text-muted">{HOW_TO[d.type]}</p>
              ) : null}
              {active && d.type === "DELETE" && d.openBookingReferences.length ? (
                <p className="mt-2 text-warning">
                  Still open: {d.openBookingReferences.join(", ")}. Finish or cancel these first.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-x-6">
                {d.status === "OPEN" ? (
                  <ActionForm
                    action={setDataRequestStatusAction}
                    submitLabel="Start"
                    hidden={{ dataRequestId: d.id, status: "IN_PROGRESS" }}
                  />
                ) : null}
                {d.status === "IN_PROGRESS" && (d.type === "EXPORT" || d.type === "CORRECTION") ? (
                  <ActionForm
                    action={setDataRequestStatusAction}
                    submitLabel="Mark completed"
                    hidden={{ dataRequestId: d.id, status: "COMPLETED" }}
                  />
                ) : null}
                {active && d.type === "WITHDRAW_CONTACT" ? (
                  <ActionForm
                    action={withdrawContactAction}
                    submitLabel="Stop contacting them"
                    hidden={{ dataRequestId: d.id }}
                  />
                ) : null}
                {active ? (
                  <ActionForm
                    action={setDataRequestStatusAction}
                    submitLabel="Reject"
                    secondary
                    hidden={{ dataRequestId: d.id, status: "REJECTED" }}
                    confirm="The request will be closed as rejected. Tell the requester why."
                  />
                ) : null}
              </div>
              {active && d.type === "DELETE" ? (
                <ActionForm
                  action={anonymiseDataRequestAction}
                  submitLabel="Anonymise now"
                  secondary
                  hidden={{ dataRequestId: d.id }}
                  confirm="This removes the customer's personal details for good. It cannot be undone."
                >
                  <Field
                    name="totpCode"
                    label="Your 6-digit code"
                    autoComplete="one-time-code"
                    inputMode="numeric"
                  />
                </ActionForm>
              ) : null}
            </li>
          );
        })}
      </ul>
    </StaffFrame>
  );
}
