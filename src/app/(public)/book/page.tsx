import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { BookingForm } from "@/components/site/BookingForm";
import { ChargeRules } from "@/components/site/ChargeRules";
import { PageIntro } from "@/components/site/PageIntro";
import { Section } from "@/components/ui/Section";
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

export default function BookPage() {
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
              <LoadedForm />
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

async function LoadedForm() {
  await connection();
  const now = new Date();
  const [services, concerns, actor] = await Promise.all([
    getPublicServices(now),
    listPublicConcerns(GUEST),
    getActor(),
  ]);
  const { min, max } = preferredDateRange(now);
  return (
    <ChargeRules>
      {(c) => (
        <BookingForm
          services={services.map((s) => ({ id: s.id, name: s.name, description: s.description }))}
          concerns={concerns.map((c) => ({ id: c.id, label: c.label }))}
          dateMin={min}
          dateMax={max}
          charges={{ cancel: c.cancel, reschedule: c.reschedule, fromStatus: c.fromStatus }}
          signedIn={actor.kind === "user" && actor.role === "CUSTOMER"}
        />
      )}
    </ChargeRules>
  );
}
