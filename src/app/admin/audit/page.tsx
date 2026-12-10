import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import { listAuditLog } from "@/server/repositories/staff";

export default function AuditPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Audit />
    </Suspense>
  );
}

async function Audit() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const entries = await listAuditLog(actor, { take: 200 });
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Audit log">
        <p className="mt-2">The 200 most recent entries. Times are in India time.</p>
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
