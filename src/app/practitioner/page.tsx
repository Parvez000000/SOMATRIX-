import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { PractitionerFrame } from "@/components/practitioner/PractitionerFrame";
import { STATUS_LABELS } from "@/lib/bookingStatus";
import { formatDateLong, formatIstTime, istDateString } from "@/lib/utils/time";
import { requireRoleOrLogin } from "@/server/auth/session";
import type { PractitionerBookingSummaryDTO } from "@/server/dto/booking";
import { ForbiddenError } from "@/server/errors";
import { listBookingsForPractitioner } from "@/server/repositories/bookings";

export const metadata: Metadata = { title: "My visits", robots: { index: false } };

export default function PractitionerHome() {
  return (
    <Suspense fallback={<Loading />}>
      <Home />
    </Suspense>
  );
}

function whenText(v: PractitionerBookingSummaryDTO): string {
  if (v.arrivalWindowStart && v.arrivalWindowEnd) {
    return `${formatDateLong(istDateString(v.arrivalWindowStart))}, ${formatIstTime(v.arrivalWindowStart)} to ${formatIstTime(v.arrivalWindowEnd)}`;
  }
  return `${formatDateLong(v.preferredDate)} (arrival window not set yet)`;
}

function VisitList({ visits, empty }: { visits: PractitionerBookingSummaryDTO[]; empty: string }) {
  if (visits.length === 0) return <p className="mt-3">{empty}</p>;
  return (
    <ul className="mt-4 flex flex-col gap-4">
      {visits.map((v) => (
        <li key={v.id} className="rounded-xl border border-line bg-paper p-5">
          <p className="text-lg font-semibold">
            <Link className="text-sage-700 underline" href={`/practitioner/visits/${v.id}`}>
              {v.serviceName ?? "Service to be confirmed"}
            </Link>
          </p>
          <p className="mt-1">{whenText(v)}</p>
          <p className="mt-1">
            Status: <strong>{STATUS_LABELS[v.status]}</strong>
          </p>
          <p className="mt-1 text-sm text-muted">
            {v.detailsAvailable
              ? "Customer details can be opened now."
              : "Customer details appear closer to the visit."}
          </p>
        </li>
      ))}
    </ul>
  );
}

async function Home() {
  const { session, actor } = await requireRoleOrLogin(["PRACTITIONER"]);
  await connection();
  let visits: PractitionerBookingSummaryDTO[] | null = null;
  try {
    visits = await listBookingsForPractitioner(actor);
  } catch (err) {
    if (!(err instanceof ForbiddenError)) throw err;
  }
  if (visits === null) {
    return (
      <PractitionerFrame name={session.name} title="My visits">
        <p className="mt-6 max-w-prose">
          Your practitioner record is not active yet, so no visits can be shown. The SOMATRIX team
          will contact you once your credentials are checked.
        </p>
      </PractitionerFrame>
    );
  }
  const current = visits.filter((v) =>
    ["PRACTITIONER_ASSIGNED", "CONFIRMED", "VISIT_IN_PROGRESS"].includes(v.status),
  );
  const past = visits.filter((v) => !current.includes(v));
  return (
    <PractitionerFrame
      name={session.name}
      title="My visits"
      intro="Visits the SOMATRIX team has assigned to you. A customer's address and contact details appear only shortly before the visit and for a short time after it."
    >
      <section aria-labelledby="upcoming" className="mt-8">
        <h2 id="upcoming" className="text-2xl font-semibold">
          Upcoming and in progress
        </h2>
        <VisitList visits={[...current].reverse()} empty="No upcoming visits." />
      </section>
      <section aria-labelledby="past" className="mt-12">
        <h2 id="past" className="text-2xl font-semibold">
          Past visits
        </h2>
        <VisitList visits={past} empty="No past visits yet." />
      </section>
    </PractitionerFrame>
  );
}
