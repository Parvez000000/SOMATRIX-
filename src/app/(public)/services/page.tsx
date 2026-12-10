import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { BOOK_HREF, BOOK_LABEL } from "@/components/site/nav";
import { PageIntro } from "@/components/site/PageIntro";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Section";
import { formatRupees } from "@/lib/utils/money";
import { GUEST } from "@/server/authz/actor";
import type { PublicServiceDTO } from "@/server/dto/catalog";
import { listPublicConcerns } from "@/server/repositories/concerns";
import { listPublicServices } from "@/server/repositories/services";

export const metadata: Metadata = {
  title: "Services",
  description:
    "Home visit services SOMATRIX can arrange in Delhi and Delhi NCR, and the concerns you can ask a practitioner to assess.",
  alternates: { canonical: "/services" },
};

/** Scope wording from the brief, by service. Shown with the admin-written description. */
const SCOPE: Record<string, string> = {
  "physiotherapy-home-visit":
    "Assessment and therapy within the practitioner's verified qualifications and scope.",
  "chiropractic-care":
    "Only from a verified practitioner approved for it, and within their lawful scope.",
  "dry-cupping-therapy":
    "Only from a verified practitioner approved for it, after their training and a check that it suits you.",
};

export default function ServicesPage() {
  return (
    <>
      <PageIntro
        title="Services"
        lead={
          <p>
            These are the services we can arrange at home right now. We list a service only when we
            have a verified practitioner approved to provide it.
          </p>
        }
      />
      <Section labelledBy="services-heading">
        <h2 id="services-heading" className="sr-only">
          Services we offer
        </h2>
        <Suspense fallback={<p className="text-muted">Loading services…</p>}>
          <ServiceList />
        </Suspense>
        <p className="mt-10 flex max-w-prose items-start gap-2.5">
          <Icon name="location" className="mt-1 size-5 shrink-0 text-sage-700" />
          <span>
            We visit homes in Delhi and Delhi NCR, subject to pin code.{" "}
            <Link href="/#check-area" className="font-semibold text-sage-700 underline">
              Check your pin code
            </Link>
          </span>
        </p>
      </Section>

      <Section tone="sand" labelledBy="concerns-heading">
        <div className="grid gap-10 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:gap-16">
          <div>
            <h2 id="concerns-heading" className="text-3xl sm:text-4xl">
              Common concerns
            </h2>
            <p className="mt-4 max-w-prose">
              You do not need to know which service you need. You can tell us what is bothering you
              instead. A concern is the reason you would like an assessment. It is not a promise
              that it can be treated at home.
            </p>
            <p className="mt-4 max-w-prose text-muted">
              The practitioner checks whether a home visit is right for you. For long-term body pain
              in particular, the practitioner decides whether a home visit is appropriate.
            </p>
          </div>
          <Suspense fallback={<p className="text-muted">Loading concerns…</p>}>
            <ConcernList />
          </Suspense>
        </div>
      </Section>

      <Section labelledBy="unsure-heading">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <h2 id="unsure-heading" className="text-3xl">
              Not sure what to choose?
            </h2>
            <p className="mt-3">
              Choose &ldquo;Not sure, help me choose&rdquo; when you book. Our team will talk it
              through with you on the call.
            </p>
          </div>
          <ButtonLink href={BOOK_HREF}>{BOOK_LABEL}</ButtonLink>
        </div>
      </Section>
    </>
  );
}

function feeText(s: PublicServiceDTO): string | null {
  const { feeGuidanceMinPaise: min, feeGuidanceMaxPaise: max } = s;
  if (min != null && max != null) {
    return min === max
      ? `About ${formatRupees(min)}`
      : `Usually ${formatRupees(min)} to ${formatRupees(max)}`;
  }
  if (min != null) return `From ${formatRupees(min)}`;
  return null;
}

async function ServiceList() {
  await connection();
  const services = await listPublicServices(GUEST);
  if (services.length === 0) {
    return (
      <Notice tone="info" title="No services are open for requests right now">
        <p>
          Please{" "}
          <Link href="/contact" className="font-semibold text-sage-700 underline">
            contact us
          </Link>{" "}
          and we will let you know when we can visit.
        </p>
      </Notice>
    );
  }
  return (
    <ul
      className="grid gap-6 lg:grid-cols-[repeat(auto-fit,minmax(22rem,1fr))]"
      data-testid="service-list"
    >
      {services.map((s, i) => {
        const fee = feeText(s);
        return (
          <li key={s.id} className={i === 0 ? "lg:col-span-full" : undefined}>
            <Card as="article" className="h-full" aria-labelledby={`svc-${s.slug}`}>
              <div
                className={
                  i === 0
                    ? "grid gap-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:gap-12"
                    : undefined
                }
              >
                <div>
                  <h3 id={`svc-${s.slug}`} className="text-2xl sm:text-3xl">
                    {s.name}
                  </h3>
                  <p className="mt-3 max-w-prose">{s.description}</p>
                </div>
                <dl
                  className={
                    i === 0 ? "space-y-4 border-line md:border-l md:pl-10" : "mt-5 space-y-4"
                  }
                >
                  {SCOPE[s.slug] ? (
                    <div>
                      <dt className="font-bold">Scope</dt>
                      <dd className="text-muted">{SCOPE[s.slug]}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="font-bold">Fee</dt>
                    <dd className="text-muted">
                      {fee ? `${fee}, travel included. ` : ""}Our team tells you the exact fee on
                      the call, before you confirm. You pay after the visit.
                    </dd>
                  </div>
                </dl>
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

async function ConcernList() {
  await connection();
  const concerns = await listPublicConcerns(GUEST);
  if (concerns.length === 0) return null;
  return (
    <ul className="divide-y divide-line self-start rounded-lg border border-line bg-paper">
      {concerns.map((c) => (
        <li key={c.id} className="px-5 py-3.5 font-semibold">
          {c.label}
        </li>
      ))}
    </ul>
  );
}
