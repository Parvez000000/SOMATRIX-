import Link from "next/link";
import { Suspense } from "react";

import { Field, TextArea } from "@/components/forms/Form";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { formatRupees } from "@/lib/utils/money";
import { formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import { listPendingCharges } from "@/server/repositories/changeRequests";

import { waiveChargeAction } from "../actions";

export default function ChargesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Charges />
    </Suspense>
  );
}

async function Charges() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const charges = await listPendingCharges(actor);
  return (
    <StaffFrame
      session={session}
      title="Pending charges"
      intro="Charges are recorded when a customer cancels or reschedules after confirmation. Collection is manual. Waiving needs a reason and a fresh 2FA code."
    >
      {charges.length === 0 ? <p className="mt-6">No pending charges.</p> : null}
      <ul className="mt-6 flex flex-col gap-4">
        {charges.map((c) => (
          <li key={c.id} className="rounded-lg border border-line bg-paper p-5">
            <p className="text-lg font-semibold">
              {c.type === "CANCELLATION" ? "Cancellation" : "Rescheduling"} charge{" "}
              {formatRupees(c.amountPaise)} ·{" "}
              <Link className="text-sage-700 underline" href={`/ops/requests/${c.bookingId}`}>
                {c.reference}
              </Link>
            </p>
            <p className="text-muted">Recorded {formatIst(c.createdAt)}</p>
            <details className="mt-2">
              <summary className="min-h-11 cursor-pointer text-sage-700 underline">
                Waive this charge
              </summary>
              <ActionForm
                action={waiveChargeAction}
                submitLabel="Waive charge"
                secondary
                hidden={{ chargeId: c.id }}
                confirm="The customer will no longer owe this charge. This is recorded in the audit log."
              >
                <TextArea
                  name="reason"
                  label="Reason"
                  maxLength={300}
                  helper="Short and factual. No health details."
                />
                <Field
                  name="totpCode"
                  label="Your 6-digit code"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                />
              </ActionForm>
            </details>
          </li>
        ))}
      </ul>
    </StaffFrame>
  );
}
