import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { requireRoleOr404 } from "@/server/auth/session";
import { PRACTITIONER_STATUS_LABELS } from "@/server/practitioners/status";
import { listPractitionersForOps } from "@/server/repositories/availability";

export default function OpsPractitionersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <List />
    </Suspense>
  );
}

async function List() {
  const { session, actor } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  const rows = await listPractitionersForOps(actor);
  return (
    <StaffFrame session={session} title="Practitioner availability">
      {rows.length === 0 ? (
        <p className="mt-6">No practitioners yet.</p>
      ) : (
        <ul className="mt-6 flex flex-col gap-3">
          {rows.map((p) => (
            <li key={p.id}>
              <Link
                className="font-semibold text-[#3E5849] underline"
                href={`/ops/practitioners/${p.id}`}
              >
                {p.displayName}
              </Link>{" "}
              <span className="text-[#596459]">
                · {PRACTITIONER_STATUS_LABELS[p.status as keyof typeof PRACTITIONER_STATUS_LABELS]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </StaffFrame>
  );
}
