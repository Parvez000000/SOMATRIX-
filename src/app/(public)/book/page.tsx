import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { BookingForm } from "@/components/site/BookingForm";
import { ChargeRules } from "@/components/site/ChargeRules";
import { PageIntro } from "@/components/site/PageIntro";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Section";
import { readTrackingGrantCookie } from "@/server/auth/trackingCookie";
import type { FormValues } from "@/server/bookings/requestForm";
import type { FollowUpPrefillDTO } from "@/server/dto/customerVisit";
import { getFollowUpPrefillFor } from "@/server/services/customerVisitService";
import { preferredDateRange } from "@/server/bookings/requestSchema";
import { getActor } from "@/server/auth/session";
import { GUEST } from "@/server/authz/actor";
import { listPublicConcerns } from "@/server/repositories/concerns";
import { getPublicServices } from "@/server/repositories/services";

export const metadata: Metadata = {
  title: "Book a Home Visit",
  description:
    "Ask SOMATRIX for a physiotherapy home visit in Delhi and Delhi NCR. Three short steps; our team then calls you.",
  robots: { index: false },
};

export default function BookPage(props: PageProps<"/book">) {
  return (
    <>
      <PageIntro
        title="Book a Home Visit"
        lead={
          <p>
            Three short steps. You do not need an account. When you send the request, a SOMATRIX
            representative calls you to talk it through, tells you the fee and finds a verified
            practitioner. Nothing is booked until you agree.
          </p>
        }
      />
      <Section>
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-16">
          <div className="min-w-0 max-w-3xl">
            <Suspense fallback={<Loading />}>
              <LoadedForm searchParams={props.searchParams} />
            </Suspense>
          </div>
          <aside className="space-y-4 text-muted lg:pt-2">
            <h2 className="text-xl text-ink">Already sent a request?</h2>
            <p>
              Use your reference and mobile number on the{" "}
              <Link href="/track" className="font-semibold text-sage-700 underline">
                Track a request
              </Link>{" "}
              page.
            </p>
          </aside>
        </div>
      </Section>
    </>
  );
}

async function LoadedForm({ searchParams }: { searchParams: PageProps<"/book">["searchParams"] }) {
  await connection();
  const now = new Date();
  const [services, concerns, actor, sp] = await Promise.all([
    getPublicServices(now),
    listPublicConcerns(GUEST),
    getActor(),
    searchParams,
  ]);
  const { min, max } = preferredDateRange(now);
  // Part 9: a follow-up of a completed visit, only for its owner or the guest tracking it.
  const followUpOf = typeof sp.followUp === "string" ? sp.followUp.slice(0, 40) : null;
  const prefill = followUpOf
    ? await getFollowUpPrefillFor(actor, followUpOf, await readTrackingGrantCookie(), now)
    : null;
  return (
    <>
      {prefill ? (
        <Notice tone="info" title={`Follow-up to your visit ${prefill.followUpReference}`}>
          <p>
            We have filled in what we can from that visit
            {prefill.addressLine ? ", including the address" : ""}. Please check everything, change
            anything that is different
            {prefill.addressLine ? "" : ", and type the full address again"}, and choose a new date.
          </p>
        </Notice>
      ) : followUpOf ? (
        <Notice tone="info" title="We could not fill in the earlier visit">
          <p>
            Please fill in the form as usual. If you are not signed in, look up the earlier request
            on the Track page first, then choose “Request a follow-up visit” there.
          </p>
        </Notice>
      ) : null}
      <ChargeRules>
        {(c) => (
          <BookingForm
            services={services.map((s) => ({ id: s.id, name: s.name, description: s.description }))}
            concerns={concerns.map((c) => ({ id: c.id, label: c.label }))}
            dateMin={min}
            dateMax={max}
            charges={{ cancel: c.cancel, reschedule: c.reschedule, fromStatus: c.fromStatus }}
            signedIn={actor.kind === "user" && actor.role === "CUSTOMER"}
            followUpOf={prefill?.followUpOfBookingId}
            initialValues={prefill ? followUpValues(prefill) : undefined}
          />
        )}
      </ChargeRules>
    </>
  );
}

function followUpValues(p: FollowUpPrefillDTO): FormValues {
  const v: FormValues = { locality: p.locality, pinCode: p.pinCode };
  if (p.need) v.need = p.need;
  if (p.addressLine) v.addressLine = p.addressLine;
  if (p.landmark) v.landmark = p.landmark;
  if (p.accessInstructions) v.accessInstructions = p.accessInstructions;
  return v;
}
