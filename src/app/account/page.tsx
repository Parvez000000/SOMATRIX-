import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOrLogin } from "@/server/auth/session";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default function AccountPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Account />
    </Suspense>
  );
}

async function Account() {
  const { session } = await requireRoleOrLogin(["CUSTOMER"]);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Your account">
        <p className="mt-4 max-w-prose">
          Your visit requests will appear here. {/* Part 6: booking list. */}
        </p>
      </PageShell>
    </>
  );
}
