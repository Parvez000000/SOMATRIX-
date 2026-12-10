import type { Metadata } from "next";
import Link from "next/link";

import { ChargeRulesList } from "@/components/site/ChargeRules";
import { BOOK_HREF, BOOK_LABEL } from "@/components/site/nav";
import { PageIntro } from "@/components/site/PageIntro";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { Section } from "@/components/ui/Section";
import { type BookingStatusName, STATUS_LABELS, STATUS_PATH } from "@/lib/bookingStatus";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "What happens after you ask SOMATRIX for a home visit: the call, the fee, seeing your practitioner before you confirm, the visit and paying afterwards.",
  alternates: { canonical: "/how-it-works" },
};

const STATUS_MEANING: Partial<Record<BookingStatusName, string>> = {
  REQUEST_RECEIVED: "We have your request. Nothing is booked yet.",
  AWAITING_CUSTOMER_CALL: "Our team is trying to reach you by phone.",
  AVAILABILITY_CHECKED: "We have spoken, and checked your area and when someone is free.",
  PRACTITIONER_ASSIGNED:
    "We have chosen a verified practitioner. You see their name and credentials and tell us if you are happy to go ahead.",
  CONFIRMED:
    "The visit is booked: you have the practitioner's name, the arrival window and the fee.",
  VISIT_IN_PROGRESS: "The practitioner is with you.",
  COMPLETED:
    "The visit is done. You can ask for a receipt, tell us how it went, or ask for a follow-up.",
};

export default function HowItWorksPage() {
  return (
    <>
      <PageIntro
        title="How it works"
        lead={
          <p>
            From your request to the practitioner at your door, here is what happens, who does it,
            and what it costs.
          </p>
        }
      />

      <Section labelledBy="steps-heading">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-16">
          <div>
            <h2 id="steps-heading" className="text-3xl">
              Step by step
            </h2>
            <ol className="mt-8 space-y-8 border-l-2 border-line pl-6 sm:pl-8">
              <li>
                <h3 className="text-xl">1. You send a request</h3>
                <p className="mt-2 max-w-prose">
                  Choose a service or a concern, or &ldquo;Not sure, help me choose&rdquo;. Tell us
                  your name and mobile number, who the visit is for, the full home address with pin
                  code, and a preferred date and time. You will see the fee and charge rules before
                  you send it.
                </p>
              </li>
              <li>
                <h3 className="text-xl">2. We call you</h3>
                <p className="mt-2 max-w-prose">
                  A SOMATRIX representative calls you to understand the request, check that we cover
                  your area and that a practitioner is free, and tell you the estimated fee. Your
                  request says &ldquo;Request received&rdquo; until then; it is not a booking yet.
                </p>
              </li>
              <li>
                <h3 className="text-xl">3. You see who is coming, and agree</h3>
                <p className="mt-2 max-w-prose">
                  We assign a suitable verified practitioner. Before we confirm, you see their name
                  and their credentials exactly as we verified them, and you tell our representative
                  you are happy to go ahead.
                </p>
              </li>
              <li>
                <h3 className="text-xl">4. Your visit is confirmed</h3>
                <p className="mt-2 max-w-prose">
                  You get the practitioner&rsquo;s name, the expected arrival window, the fee and
                  how to pay.
                </p>
              </li>
              <li>
                <h3 className="text-xl">5. The visit</h3>
                <p className="mt-2 max-w-prose">
                  The practitioner first checks whether a home visit suits your situation, then
                  provides only the services they are verified for. They do not prescribe medicines.
                </p>
              </li>
              <li>
                <h3 className="text-xl">6. You pay, and we follow up</h3>
                <p className="mt-2 max-w-prose">
                  You pay the practitioner after the visit, by cash or UPI. Afterwards you can ask
                  for a receipt, give feedback, or ask for a follow-up visit.
                </p>
              </li>
            </ol>
          </div>
          <aside aria-label="Before you start" className="space-y-6 lg:pt-14">
            <PhotoSlot name="how-it-works-call" tone="sky" />
            <Notice tone="important" title="Not an emergency service">
              <p>
                For urgent help, call{" "}
                <a href="tel:112" className="font-bold text-sage-700 underline">
                  112
                </a>
                .
              </p>
            </Notice>
          </aside>
        </div>
      </Section>

      <Section tone="sand" labelledBy="status-heading">
        <h2 id="status-heading" className="text-3xl">
          What the status of your request means
        </h2>
        <p className="mt-3 max-w-prose text-muted">
          You will see these words when you check on your request.
        </p>
        <dl className="mt-8 grid max-w-4xl gap-x-10 divide-y divide-line border-y border-line">
          {STATUS_PATH.map((s) => (
            <div key={s} className="grid gap-1 py-4 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-6">
              <dt className="font-bold">{STATUS_LABELS[s]}</dt>
              <dd>{STATUS_MEANING[s]}</dd>
            </div>
          ))}
          <div className="grid gap-1 py-4 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-6">
            <dt className="font-bold">
              {STATUS_LABELS.RESCHEDULED} or {STATUS_LABELS.CANCELLED}
            </dt>
            <dd>The time was changed, or the request was cancelled (by you or by us).</dd>
          </div>
        </dl>
      </Section>

      <Section labelledBy="money-heading">
        <div className="grid gap-12 md:grid-cols-2 md:gap-16">
          <div>
            <h2 id="money-heading" className="text-3xl">
              Fees and payment
            </h2>
            <ul className="mt-6 max-w-prose space-y-3">
              <li>Our team quotes the fee on the call, after checking your request.</li>
              <li>Travel is included in the fee. It is never a separate charge.</li>
              <li>
                You pay the practitioner after the visit, by cash or UPI. There is no online
                payment.
              </li>
            </ul>
          </div>
          <div>
            <h2 className="text-3xl">Cancelling or changing the time</h2>
            <div className="mt-6 max-w-prose">
              <ChargeRulesList />
            </div>
            <p className="mt-4">
              <Link href="/cancellation-policy" className="font-semibold text-sage-700 underline">
                Read the full cancellation and rescheduling policy
              </Link>
            </p>
          </div>
        </div>
      </Section>

      <Section tone="sand" labelledBy="prepare-heading">
        <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:gap-16">
          <div>
            <h2 id="prepare-heading" className="text-3xl">
              Before the visit
            </h2>
            <p className="mt-3 text-muted">A few things that make the visit easier for everyone.</p>
            <p className="mt-3 text-sm text-muted">NEEDS CLINICAL REVIEW: preparation advice.</p>
          </div>
          <ul className="max-w-prose list-disc space-y-3 pl-6 marker:text-clay-600">
            <li>
              Keep your phone nearby around the arrival window, so the practitioner can reach you.
            </li>
            <li>
              Make a little space to move around, with a firm bed, mat or chair if you have one.
            </li>
            <li>Wear loose, comfortable clothes.</li>
            <li>
              Keep any recent reports or prescriptions ready in case the practitioner asks to see
              them. Please do not type detailed medical records into our forms.
            </li>
            <li>
              If the visit is for someone else, it helps if a family member or carer is at home.
            </li>
            <li>
              Tell us about any access needs, such as stairs, a lift or a gate code, when you book.
            </li>
          </ul>
        </div>
      </Section>

      <Section labelledBy="ready-heading">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <h2 id="ready-heading" className="text-3xl">
            Ready to ask for a visit?
          </h2>
          <ButtonLink href={BOOK_HREF}>{BOOK_LABEL}</ButtonLink>
        </div>
      </Section>
    </>
  );
}
