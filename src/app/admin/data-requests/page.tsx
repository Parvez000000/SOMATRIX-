import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { formatIst } from "@/lib/utils/time";
import { getRequestContext } from "@/server/auth/context";
import { requireRoleOr404 } from "@/server/auth/session";
import { listDataRequests } from "@/server/repositories/adminData";

import { setDataRequestStatusAction } from "../actions";

const TYPE = {
  EXPORT: "Copy of their data",
  DELETE: "Delete their data",
  CORRECTION: "Correct their data",
} as const;
const STATUS = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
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
      intro="Requests to see, correct or delete personal data. Customers can send them from Part 9; until then they are added by the team. Viewing this list is recorded in the audit log."
    >
      {rows.length === 0 ? <p className="mt-6">No data requests.</p> : null}
      <ul className="mt-6 flex flex-col gap-4">
        {rows.map((d) => (
          <li key={d.id} className="rounded-lg border border-line bg-paper p-5">
            <p className="text-lg font-semibold">
              {TYPE[d.type]} · {STATUS[d.status]}
            </p>
            <p className="text-muted">
              Received {formatIst(d.createdAt)} · Reference given: {d.requesterReference}
              {d.bookingReference ? ` · Request ${d.bookingReference}` : ""}
              {d.hasAccount ? " · Has an account" : ""}
            </p>
            {d.details ? <p className="mt-2 whitespace-pre-line">{d.details}</p> : null}
            <div className="flex flex-wrap gap-x-6">
              {d.status === "OPEN" ? (
                <ActionForm
                  action={setDataRequestStatusAction}
                  submitLabel="Start"
                  hidden={{ dataRequestId: d.id, status: "IN_PROGRESS" }}
                />
              ) : null}
              {d.status === "IN_PROGRESS" ? (
                <ActionForm
                  action={setDataRequestStatusAction}
                  submitLabel="Mark completed"
                  hidden={{ dataRequestId: d.id, status: "COMPLETED" }}
                />
              ) : null}
              {d.status === "OPEN" || d.status === "IN_PROGRESS" ? (
                <ActionForm
                  action={setDataRequestStatusAction}
                  submitLabel="Reject"
                  secondary
                  hidden={{ dataRequestId: d.id, status: "REJECTED" }}
                  confirm="The request will be closed as rejected. Tell the requester why."
                />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </StaffFrame>
  );
}
