import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { AvailabilityEditor } from "@/components/staff/AvailabilityEditor";
import { requireRoleOr404 } from "@/server/auth/session";
import { NotFoundError } from "@/server/errors";
import { getAvailability } from "@/server/repositories/availability";

export default function OpsAvailabilityPage(props: PageProps<"/ops/practitioners/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Availability params={props.params} />
    </Suspense>
  );
}

async function Availability({
  params,
}: {
  params: PageProps<"/ops/practitioners/[id]">["params"];
}) {
  const { session, actor } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  const { id } = await params;
  let availability;
  try {
    availability = await getAvailability(actor, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title={`${availability.displayName}: availability`}>
        <p className="mt-2">
          <Link className="text-[#3E5849] underline" href="/ops/practitioners">
            All practitioners
          </Link>
        </p>
        <p className="mt-4 max-w-prose">
          Changes are recorded with your name. Agree any change with the practitioner first.
        </p>
        <AvailabilityEditor availability={availability} />
      </PageShell>
    </>
  );
}
