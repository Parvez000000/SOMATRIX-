import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOr404 } from "@/server/auth/session";
import { can, SYSTEM } from "@/server/authz/can";

export default function AdminHome() {
  return (
    <Suspense fallback={<Loading />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const { session, actor } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Administration">
        <ul className="mt-6 flex flex-col gap-3">
          {can(actor, "user.invite", SYSTEM) ? (
            <li>
              <Link className="text-[#3E5849] underline" href="/admin/users">
                Staff accounts and invitations
              </Link>
            </li>
          ) : null}
          {can(actor, "coverage.manage", SYSTEM) ? (
            <li>
              <Link className="text-[#3E5849] underline" href="/admin/coverage">
                Coverage areas (pin codes)
              </Link>
            </li>
          ) : null}
          {actor.role === "ADMIN" ? (
            <li>
              <Link className="text-[#3E5849] underline" href="/admin/practitioners">
                Practitioners and credentials
              </Link>
            </li>
          ) : null}
          {can(actor, "auditLog.read", SYSTEM) ? (
            <li>
              <Link className="text-[#3E5849] underline" href="/admin/audit">
                Audit log
              </Link>
            </li>
          ) : null}
          <li>
            <Link className="text-[#3E5849] underline" href="/ops">
              Operations
            </Link>
          </li>
        </ul>
      </PageShell>
    </>
  );
}
