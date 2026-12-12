import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { formatRupees } from "@/lib/utils/money";
import { formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import { listCompletedVisits } from "@/server/repositories/adminData";

const PAYMENT = { CASH: "Cash", UPI: "UPI", OTHER: "Other" } as const;

export default function ReconciliationPage(props: PageProps<"/admin/reconciliation">) {
  return (
    <Suspense fallback={<Loading />}>
      <Reconciliation searchParams={props.searchParams} />
    </Suspense>
  );
}

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Reconciliation({
  searchParams,
}: {
  searchParams: PageProps<"/admin/reconciliation">["searchParams"];
}) {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const sp = await searchParams;
  const { from, to, visits, totalCollectedPaise } = await listCompletedVisits(actor, {
    from: pick(sp.from) || undefined,
    to: pick(sp.to) || undefined,
  });
  return (
    <StaffFrame
      session={session}
      title="Completed visits and amounts collected"
      intro="Amounts are what practitioners recorded after each visit. Dates are in India time."
    >
      <form method="get" className="mt-6 flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="from" className="font-semibold">
            From
          </label>
          <input
            id="from"
            name="from"
            type="date"
            defaultValue={from}
            className="min-h-11 rounded-md border border-field-border bg-paper px-3"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="to" className="font-semibold">
            To
          </label>
          <input
            id="to"
            name="to"
            type="date"
            defaultValue={to}
            className="min-h-11 rounded-md border border-field-border bg-paper px-3"
          />
        </div>
        <button
          type="submit"
          className="min-h-11 rounded-md bg-sage-600 px-5 font-semibold text-white hover:bg-sage-700"
        >
          Show
        </button>
        <Link
          className="inline-flex min-h-11 items-center text-sage-700 underline"
          href={`/admin/reconciliation/export?from=${from}&to=${to}`}
          prefetch={false}
        >
          Download CSV
        </Link>
      </form>
      <p className="mt-6" role="status">
        {visits.length} completed visit{visits.length === 1 ? "" : "s"}. Collected in total:{" "}
        {formatRupees(totalCollectedPaise)}.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line">
              {[
                "Reference",
                "Completed",
                "Service",
                "Practitioner",
                "Quoted",
                "Collected",
                "Method",
              ].map((h) => (
                <th key={h} scope="col" className="py-2 pr-4">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visits.map((v) => (
              <tr key={v.bookingId} className="border-b border-line align-top">
                <td className="py-2 pr-4">{v.reference}</td>
                <td className="py-2 pr-4 whitespace-nowrap">{formatIst(v.completedAt)}</td>
                <td className="py-2 pr-4">{v.serviceName ?? ""}</td>
                <td className="py-2 pr-4">{v.practitionerName ?? ""}</td>
                <td className="py-2 pr-4">
                  {v.quotedFeePaise !== null ? formatRupees(v.quotedFeePaise) : ""}
                </td>
                <td className="py-2 pr-4">
                  {v.collectedPaise !== null ? (
                    formatRupees(v.collectedPaise)
                  ) : (
                    <span className="text-warning">Not recorded</span>
                  )}
                </td>
                <td className="py-2 pr-4">{v.paymentMethod ? PAYMENT[v.paymentMethod] : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </StaffFrame>
  );
}
