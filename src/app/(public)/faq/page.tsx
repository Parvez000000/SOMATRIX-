import type { Metadata } from "next";
import Link from "next/link";

import { ChargeRules } from "@/components/site/ChargeRules";
import { FaqItem } from "@/components/site/Faq";
import { PageIntro } from "@/components/site/PageIntro";
import { Section } from "@/components/ui/Section";

export const metadata: Metadata = {
  title: "Questions",
  description:
    "Answers about SOMATRIX home visits in Delhi and Delhi NCR: areas, fees, paying after the visit, cancelling, who visits and what to prepare.",
  alternates: { canonical: "/faq" },
};

const link = "font-semibold text-sage-700 underline";

export default function FaqPage() {
  return (
    <>
      <PageIntro
        title="Questions people ask"
        crumb="Questions"
        lead={
          <p>
            Short, honest answers. If yours is not here,{" "}
            <Link href="/contact" className={link}>
              contact us
            </Link>
            .
          </p>
        }
      />
      <Section>
        <div className="grid gap-12 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-16">
          <nav aria-label="Topics" className="hidden lg:block">
            <ul className="sticky top-6 space-y-1">
              <li>
                <a
                  href="#booking"
                  className="inline-flex min-h-11 items-center text-sage-700 underline"
                >
                  Booking
                </a>
              </li>
              <li>
                <a
                  href="#money"
                  className="inline-flex min-h-11 items-center text-sage-700 underline"
                >
                  Fees and payment
                </a>
              </li>
              <li>
                <a
                  href="#visit"
                  className="inline-flex min-h-11 items-center text-sage-700 underline"
                >
                  The visit
                </a>
              </li>
            </ul>
          </nav>
          <div className="space-y-14">
            <section aria-labelledby="booking">
              <h2 id="booking" className="text-3xl">
                Booking
              </h2>
              <div className="mt-4 border-t border-line">
                <FaqItem question="Which areas do you visit?">
                  <p>
                    Homes in Delhi and Delhi NCR, in the pin codes we cover. You can{" "}
                    <Link href="/#check-area" className={link}>
                      check your pin code
                    </Link>{" "}
                    before you ask. We do not accept requests outside our list, so we never promise
                    a visit we cannot make.
                  </p>
                </FaqItem>
                <FaqItem question="Do I need an account?">
                  <p>
                    No. You can send a request as a guest. An account only lets you see your
                    requests in one place.
                  </p>
                </FaqItem>
                <FaqItem question="Can I book for a parent or someone else?">
                  <p>
                    Yes. Tell us who the visit is for, their name and their age group (under 18, 18
                    to 59, or 60 or above). We will call you, the person who made the request.
                  </p>
                </FaqItem>
                <FaqItem question="Is my visit confirmed when I send the request?">
                  <p>
                    No. Your request is received, and a SOMATRIX representative will contact you. It
                    is only confirmed once you have spoken to us, seen who is coming and agreed.
                  </p>
                </FaqItem>
                <FaqItem question="I am not sure which service I need.">
                  <p>
                    Choose &ldquo;Not sure, help me choose&rdquo;, or pick the concern closest to
                    yours. A concern is the reason you would like an assessment; it is not a promise
                    of treatment.
                  </p>
                </FaqItem>
                <FaqItem question="Is SOMATRIX for emergencies?">
                  <p>
                    No. We arrange planned home visits. For urgent help, call{" "}
                    <a href="tel:112" className={link}>
                      112
                    </a>
                    .
                  </p>
                </FaqItem>
              </div>
            </section>

            <section aria-labelledby="money">
              <h2 id="money" className="text-3xl">
                Fees and payment
              </h2>
              <div className="mt-4 border-t border-line">
                <FaqItem question="How much does a visit cost?">
                  <p>
                    It depends on what you need. Our team tells you the fee on the call, after
                    checking your request and before anything is confirmed.
                  </p>
                </FaqItem>
                <FaqItem question="Is travel extra?">
                  <p>No. Travel is included in the fee.</p>
                </FaqItem>
                <FaqItem question="How do I pay?">
                  <p>
                    You pay the practitioner after the visit, by cash or UPI. There is no online
                    payment.
                  </p>
                </FaqItem>
                <FaqItem question="What if I need to cancel or change the time?">
                  <ChargeRules>
                    {(c) => (
                      <p>
                        You can ask us at any time, and our team makes the change. If you ask after
                        the visit is {c.fromStatus.toLowerCase()}, cancelling costs {c.cancel} and
                        rescheduling costs {c.reschedule}. Before that, there is no charge, and
                        there is never a charge when SOMATRIX cancels or reschedules.
                      </p>
                    )}
                  </ChargeRules>
                  <p className="text-sm text-muted">NEEDS CONFIRMATION by the founders.</p>
                  <p>
                    <Link href="/cancellation-policy" className={link}>
                      Cancellation and rescheduling policy
                    </Link>
                  </p>
                </FaqItem>
              </div>
            </section>

            <section aria-labelledby="visit">
              <h2 id="visit" className="text-3xl">
                The visit
              </h2>
              <div className="mt-4 border-t border-line">
                <FaqItem question="Who will visit me?">
                  <p>
                    A practitioner whose identity, qualifications and, where it applies,
                    registration we have checked, and who is approved for the service you need. You
                    see their name and verified credentials before you confirm.
                  </p>
                </FaqItem>
                <FaqItem question="Will the practitioner treat anything I ask?">
                  <p>
                    They first check whether a home visit suits your situation. They only provide
                    services they are verified for, and they will tell you if a home visit is not
                    suitable. No one can promise a particular result.
                  </p>
                </FaqItem>
                <FaqItem question="Do practitioners prescribe medicines?">
                  <p>No. Our practitioners do not prescribe medicines.</p>
                </FaqItem>
                <FaqItem question="What should I prepare?">
                  <p>
                    Some space to move, loose clothes, and any recent reports in case the
                    practitioner asks. See{" "}
                    <Link href="/how-it-works#prepare-heading" className={link}>
                      before the visit
                    </Link>
                    .
                  </p>
                </FaqItem>
                <FaqItem question="Who sees my details?">
                  <p>
                    Our representatives, to arrange the visit, and the practitioner assigned to you,
                    only after you agree and only around the time of the visit. Read our{" "}
                    <Link href="/privacy" className={link}>
                      privacy notice
                    </Link>
                    .
                  </p>
                </FaqItem>
              </div>
            </section>
          </div>
        </div>
      </Section>
    </>
  );
}
