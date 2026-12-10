import type { Metadata } from "next";
import Link from "next/link";

import { ChargeRules } from "@/components/site/ChargeRules";
import { DoorwayIllustration } from "@/components/site/Illustrations";
import { BOOK_HREF, BOOK_LABEL, supportContact } from "@/components/site/nav";
import { PinCheck } from "@/components/site/PinCheck";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { Eyebrow, Section } from "@/components/ui/Section";

export const metadata: Metadata = {
  title: { absolute: "SOMATRIX: Care That Comes to You." },
  alternates: { canonical: "/" },
};

const STEPS = [
  {
    title: "You tell us what you need",
    body: "Choose a service, or the concern you would like looked at, or tell us you are not sure. Add the home address and a time that suits you. You do not need an account.",
  },
  {
    title: "Our team calls you",
    body: "A SOMATRIX representative calls to understand the request, check that we visit your pin code, and explain the fee and when a practitioner is available. Nothing is confirmed yet.",
  },
  {
    title: "You see who is coming, then confirm",
    body: "We assign a verified practitioner. Before the visit is confirmed, you see their name and their credentials as we verified them, and you tell us you are happy to go ahead.",
  },
  {
    title: "The practitioner visits, and you pay after",
    body: "They first check that a home visit suits your situation, then provide only the services they are verified for. You pay the practitioner after the visit, by cash or UPI.",
  },
] as const;

const CHECKS = [
  ["Identity", "We check who they are before they can be assigned to any visit."],
  ["Qualifications", "We check the qualifications they tell us they hold."],
  [
    "Current registration",
    "Where a registration applies to their profession, we check it is current.",
  ],
  ["Training", "For services that need specific training, we check it before approving them."],
  [
    "Approved services",
    "Each practitioner is approved service by service. They are only sent for services they are approved for.",
  ],
] as const;

export default function HomePage() {
  const { phone } = supportContact();
  return (
    <>
      {/* Hero: left-aligned text, pin code check beside it. */}
      <section aria-labelledby="hero-heading" className="bg-cream">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 pt-10 pb-16 sm:px-8 sm:pt-14 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-center lg:gap-16 lg:pt-20 lg:pb-24">
          <div className="animate-rise">
            <Eyebrow>Home visits in Delhi and Delhi NCR</Eyebrow>
            <h1
              id="hero-heading"
              className="mt-3 text-[2.75rem] leading-[1.06] sm:text-[3.75rem] sm:leading-[1.04]"
            >
              Care That Comes to You.
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed sm:text-xl text-ink">
              Ask for a qualified physiotherapist, or a related therapy service, to visit you at
              home anywhere we cover in Delhi and Delhi NCR.
            </p>
            <p className="mt-3 max-w-[34rem] text-muted">
              Our team calls you before anything is confirmed. You pay the practitioner after the
              visit.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <ButtonLink href={BOOK_HREF}>{BOOK_LABEL}</ButtonLink>
              <ButtonLink href="#how" variant="quiet">
                How a home visit works
              </ButtonLink>
            </div>
            <p className="mt-8 flex max-w-[34rem] items-start gap-2.5 border-l-2 border-clay-600 pl-4 text-sm">
              <span>
                <strong>Not an emergency service.</strong> If you or someone with you needs urgent
                help, call{" "}
                <a href="tel:112" className="font-bold text-sage-700 underline">
                  112
                </a>{" "}
                now.
              </span>
            </p>
          </div>

          <div
            id="check-area"
            className="relative rounded-lg border border-line bg-sage-100 p-6 sm:p-8 lg:-mr-4"
          >
            <DoorwayIllustration className="absolute -top-9 right-5 hidden h-20 w-auto sm:block" />
            <h2 className="max-w-[16rem] text-2xl">Check if we visit your area</h2>
            <p className="mt-2 mb-5 text-muted">
              We only book visits in pin codes we cover, so you know before you ask.
            </p>
            <PinCheck />
          </div>
        </div>
      </section>

      {/* How it works: numbered, honest, four steps. */}
      <Section tone="sand" id="how" labelledBy="how-heading">
        <div className="grid gap-10 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-16">
          <div>
            <h2 id="how-heading" className="text-3xl sm:text-4xl">
              How a home visit works
            </h2>
            <p className="mt-4 max-w-md text-muted">
              Four steps. At each one you know what happens next, and nothing is confirmed until you
              have spoken to us and agreed.
            </p>
            <PhotoSlot name="home-visit" className="mt-8 hidden max-w-md md:flex" />
            <p className="mt-6">
              <Link href="/how-it-works" className="font-semibold text-sage-700 underline">
                Read the full details of a visit
              </Link>
            </p>
          </div>
          <ol className="relative space-y-0">
            {STEPS.map((step, i) => (
              <li
                key={step.title}
                className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-4 border-t border-line py-6 first:border-t-0 first:pt-0 sm:grid-cols-[4rem_minmax(0,1fr)]"
              >
                <span
                  aria-hidden="true"
                  className="font-serif text-4xl leading-none text-clay-700 sm:text-5xl"
                >
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-xl sm:text-2xl">
                    <span className="sr-only">Step {i + 1}: </span>
                    {step.title}
                  </h3>
                  <p className="mt-2 max-w-prose">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Section>

      {/* What home visits are not. */}
      <Section labelledBy="limits-heading">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-16">
          <div>
            <h2 id="limits-heading" className="text-3xl sm:text-4xl">
              What a home visit is not
            </h2>
            <p className="mt-4 max-w-md text-muted">
              We would rather be clear about our limits than have you rely on us for something we do
              not do.
            </p>
          </div>
          <div className="rounded-lg border border-clay-600/30 bg-clay-100 p-6 sm:p-8">
            <h3 className="flex items-center gap-2.5 text-2xl">
              <Icon name="important" className="size-7 text-clay-700" />
              Not an emergency service
            </h3>
            <p className="mt-2">
              We arrange planned visits, and it takes time to call you and assign a practitioner. If
              you need urgent help, call{" "}
              <a href="tel:112" className="font-bold text-sage-700 underline">
                112
              </a>
              .
            </p>
            <ul className="mt-6 space-y-4 border-t border-clay-600/25 pt-6">
              <li>
                <strong>Not a promise of a result.</strong> A practitioner assesses your concern and
                explains what they can do. No one can promise a cure.
              </li>
              <li>
                <strong>Not a source of medicines.</strong> Our practitioners do not prescribe
                medicines.
              </li>
              <li>
                <strong>Not outside what they are verified for.</strong> Practitioners provide only
                the services they are verified and approved for.
              </li>
              <li>
                <strong>Not outside our area.</strong> We only book visits in pin codes we cover in
                Delhi and Delhi NCR.
              </li>
            </ul>
          </div>
        </div>
      </Section>

      {/* How practitioners are checked. */}
      <Section tone="sand" labelledBy="checks-heading">
        <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-16">
          <div className="md:order-2">
            <h2 id="checks-heading" className="text-3xl sm:text-4xl">
              How we check practitioners
            </h2>
            <p className="mt-4 max-w-prose">
              Someone coming into your home should be who they say they are, and qualified for what
              they do. Before anyone can be assigned to a visit, our team checks:
            </p>
            <dl className="mt-6 divide-y divide-line border-y border-line">
              {CHECKS.map(([term, detail]) => (
                <div
                  key={term}
                  className="grid gap-1 py-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4"
                >
                  <dt className="flex items-center gap-2 font-bold">
                    <Icon name="check" className="size-5 text-sage-600" />
                    {term}
                  </dt>
                  <dd className="pl-7 sm:pl-0">{detail}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 max-w-prose">
              You see the practitioner&rsquo;s name and their credentials exactly as we verified
              them before you confirm.{" "}
              <Link
                href="/practitioner-verification"
                className="font-semibold text-sage-700 underline"
              >
                How we verify practitioners
              </Link>
            </p>
          </div>
          <PhotoSlot name="practitioner-checks" tone="clay" className="md:order-1 md:mt-2" />
        </div>
      </Section>

      {/* Money, plainly. */}
      <Section labelledBy="fees-heading">
        <div className="grid gap-8 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:gap-16">
          <div>
            <h2 id="fees-heading" className="text-3xl sm:text-4xl">
              What it costs, and how you pay
            </h2>
            <ul className="mt-6 max-w-prose space-y-4">
              <li>
                <strong>You hear the fee on the call.</strong> Our team tells you the fee after
                checking your request, before you confirm anything.
              </li>
              <li>
                <strong>Travel is included.</strong> There is no separate travel charge.
              </li>
              <li>
                <strong>You pay after the visit.</strong> Pay the practitioner by cash or UPI once
                the visit is done. There is no online payment.
              </li>
            </ul>
          </div>
          <div className="self-start rounded-lg border border-line bg-paper p-6">
            <h3 className="text-xl">If plans change</h3>
            <ChargeRules>
              {(c) => (
                <p className="mt-2">
                  Cancelling after your visit is confirmed costs {c.cancel}; changing the time costs{" "}
                  {c.reschedule}. Before that, there is no charge.
                </p>
              )}
            </ChargeRules>
            <p className="mt-2 text-sm text-muted">NEEDS CONFIRMATION by the founders.</p>
            <p className="mt-3">
              <Link href="/cancellation-policy" className="font-semibold text-sage-700 underline">
                Cancellation and rescheduling
              </Link>
            </p>
          </div>
        </div>
      </Section>

      {/* Closing action. */}
      <section aria-labelledby="ask-heading" className="border-t border-line bg-sage-100">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-14 sm:px-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 id="ask-heading" className="text-3xl">
              Tell us what you need
            </h2>
            <p className="mt-3">
              It takes a few minutes. Our team will call you to arrange the rest, and nothing is
              confirmed until you agree.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <ButtonLink href={BOOK_HREF}>{BOOK_LABEL}</ButtonLink>
            {phone ? (
              <ButtonLink href={phone.href} variant="secondary" icon="phone">
                Call {phone.display}
              </ButtonLink>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
