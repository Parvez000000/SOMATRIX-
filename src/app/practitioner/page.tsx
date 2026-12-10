import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOrLogin } from "@/server/auth/session";

export const metadata: Metadata = { title: "Practitioner", robots: { index: false } };

export default function PractitionerHome() {
  return (
    <Suspense fallback={<Loading />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const { session } = await requireRoleOrLogin(["PRACTITIONER"]);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Your visits">
        <p className="mt-4">Your assigned visits will appear here (Part 8).</p>
        <p className="mt-4">
          <Link className="text-[#3E5849] underline" href="/practitioner/profile">
            Your profile, credentials and availability
          </Link>
        </p>
      </PageShell>
    </>
  );
}
