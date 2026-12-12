import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { PractitionerFrame } from "@/components/practitioner/PractitionerFrame";
import { AvailabilityEditor } from "@/components/staff/AvailabilityEditor";
import { requireRoleOrLogin } from "@/server/auth/session";
import { getOwnPractitionerRecord } from "@/server/repositories/practitioners";

export const metadata: Metadata = { title: "My availability", robots: { index: false } };

export default function OwnAvailabilityPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Availability />
    </Suspense>
  );
}

async function Availability() {
  const { session, actor } = await requireRoleOrLogin(["PRACTITIONER"]);
  const record = await getOwnPractitionerRecord(actor);
  return (
    <PractitionerFrame
      name={session.name}
      title="My availability"
      intro="Times are in India time. The SOMATRIX team uses these when they assign visits. Add an exception for a day off or an extra day."
    >
      {!record ? (
        <p className="mt-6 max-w-prose">
          The SOMATRIX team has not set up your practitioner record yet.
        </p>
      ) : (
        <div className="mt-6">
          <AvailabilityEditor availability={record.availability} />
        </div>
      )}
    </PractitionerFrame>
  );
}
