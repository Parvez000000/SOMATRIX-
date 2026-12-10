import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOr404 } from "@/server/auth/session";

export default function OpsHome() {
  return (
    <Suspense fallback={<Loading />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const { session } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Operations">
        <p className="mt-4">The operations panel arrives in Part 7.</p>
        <p className="mt-4">
          <Link className="text-[#3E5849] underline" href="/ops/practitioners">
            Practitioner availability
          </Link>
        </p>
      </PageShell>
    </>
  );
}
