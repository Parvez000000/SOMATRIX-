import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import { listAuditLog, parseAuditFilters } from "@/server/repositories/staff";

export default function AuditPage(props: PageProps<"/admin/audit">) {
  return (
    <Suspense fallback={<Loading />}>
      <Audit searchParams={props.searchParams} />
    </Suspense>
  );
}

const INPUT = "min-h-11 rounded-md border border-field-border bg-paper px-3";
const ROLES = ["GUEST", "CUSTOMER", "PRACTITIONER", "REPRESENTATIVE", "ADMIN", "SYSTEM"];

async function Audit({
  searchParams,
}: {
  searchParams: PageProps<"/admin/audit">["searchParams"];
}) {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  // Filters hold codes, roles, ids and dates only (no personal data).
  const filters = parseAuditFilters(await searchParams);
  const entries = await listAuditLog(actor, { take: 200, filters });
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Audit log">
        <p className="mt-2">The 200 most recent matching entries. Times are in India time.</p>
        <form method="get" className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="a-action" className="font-semibold">
              Action
            </label>
            <input
              id="a-action"
              name="action"
              defaultValue={filters.action ?? ""}
              className={INPUT}
              autoComplete="off"
            />
            <span className="text-sm text-muted">
              Exact, or a prefix ending in a dot, such as booking.
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="a-role" className="font-semibold">
              Who (role)
            </label>
            <select
              id="a-role"
              name="actorRole"
              defaultValue={filters.actorRole ?? ""}
              className={INPUT}
            >
              <option value="">Anyone</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="a-type" className="font-semibold">
              Target type
            </label>
            <input
              id="a-type"
              name="targetType"
              defaultValue={filters.targetType ?? ""}
              className={INPUT}
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="a-target" className="font-semibold">
              Target id
            </label>
            <input
              id="a-target"
              name="targetId"
              defaultValue={filters.targetId ?? ""}
              className={INPUT}
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="a-from" className="font-semibold">
              From
            </label>
            <input
              id="a-from"
              name="from"
              type="date"
              defaultValue={filters.from ?? ""}
              className={INPUT}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="a-to" className="font-semibold">
              To
            </label>
            <input
              id="a-to"
              name="to"
              type="date"
              defaultValue={filters.to ?? ""}
              className={INPUT}
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="min-h-11 rounded-md bg-sage-600 px-5 font-semibold text-white hover:bg-sage-700"
            >
              Filter
            </button>
          </div>
        </form>
        <div className="mt-6 overflow-x-auto">
          <table className="w-full border-collapse text-left text-base">
            <thead>
              <tr className="border-b border-[#DDD3C3]">
                <th scope="col" className="py-2 pr-4">
                  When
                </th>
                <th scope="col" className="py-2 pr-4">
                  Who
                </th>
                <th scope="col" className="py-2 pr-4">
                  Action
                </th>
                <th scope="col" className="py-2 pr-4">
                  Target
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b border-[#DDD3C3] align-top">
                  <td className="py-2 pr-4 whitespace-nowrap">{formatIst(e.createdAt)}</td>
                  <td className="py-2 pr-4">
                    {e.actorRole}
                    {e.actorUserId ? (
                      <span className="block font-mono text-xs">{e.actorUserId}</span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-4 font-mono">{e.action}</td>
                  <td className="py-2 pr-4">
                    {e.targetType}
                    {e.targetId ? (
                      <span className="block font-mono text-xs">{e.targetId}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PageShell>
    </>
  );
}
