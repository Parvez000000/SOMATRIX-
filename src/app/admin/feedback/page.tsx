import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { formatIst } from "@/lib/utils/time";
import { getRequestContext } from "@/server/auth/context";
import { requireRoleOr404 } from "@/server/auth/session";
import { listFeedbackForAdmin } from "@/server/repositories/customerVisits";

export default function FeedbackPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Feedback />
    </Suspense>
  );
}

async function Feedback() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const rows = await listFeedbackForAdmin(actor, await getRequestContext());
  const average = rows.length ? rows.reduce((sum, f) => sum + f.rating, 0) / rows.length : null;
  return (
    <StaffFrame
      session={session}
      title="Customer feedback"
      intro="Ratings and comments customers left after completed visits. Only admins see these; they are not published on the site. Viewing this list is recorded in the audit log."
    >
      {rows.length === 0 ? (
        <p className="mt-6">No feedback yet.</p>
      ) : (
        <p className="mt-6 text-muted">
          {rows.length} most recent · average {average!.toFixed(1)} out of 5
        </p>
      )}
      <ul className="mt-4 flex flex-col gap-4">
        {rows.map((f) => (
          <li key={f.bookingId} className="rounded-lg border border-line bg-paper p-5">
            <p className="text-lg font-semibold">
              {f.rating} out of 5 · {f.reference}
            </p>
            <p className="text-muted">
              {formatIst(f.createdAt)}
              {f.serviceName ? ` · ${f.serviceName}` : ""}
              {f.practitionerName ? ` · ${f.practitionerName}` : ""}
            </p>
            {f.comment ? <p className="mt-2 max-w-prose whitespace-pre-line">{f.comment}</p> : null}
          </li>
        ))}
      </ul>
    </StaffFrame>
  );
}
