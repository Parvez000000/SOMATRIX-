import type { Metadata } from "next";
import Link from "next/link";

import { BOOK_HREF, BOOK_LABEL } from "@/components/site/nav";
import { PageIntro } from "@/components/site/PageIntro";
import { ButtonLink } from "@/components/ui/Button";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { Section } from "@/components/ui/Section";

export const metadata: Metadata = {
  title: "About us",
  description:
    "SOMATRIX was started by Bhavesh Kumar and Parvez Musharaff to bring verified therapy and rehabilitation professionals to people's homes in Delhi and Delhi NCR.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <>
      <PageIntro title="About SOMATRIX" crumb="About us" lead={<p>Care That Comes to You.</p>} />
      <Section>
        <div className="grid gap-12 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:gap-16">
          <div className="max-w-prose space-y-5">
            <h2 className="text-3xl">The idea</h2>
            <p>
              For many people, the hardest part of getting physiotherapy is getting there: after an
              operation, with a painful back or knee, or when an older parent cannot easily travel.
              SOMATRIX brings a qualified practitioner to the home instead.
            </p>
            <p>
              We do not simply send whoever is nearest. Our team speaks to you first, checks what
              you need, and assigns a practitioner whose identity, qualifications and approved
              services we have checked. You see who is coming before you agree, and you pay them
              after the visit.
            </p>
            <p>
              We work in Delhi and Delhi NCR, in the pin codes we can cover properly, and we say
              plainly what we do not do.
            </p>
            <h2 className="pt-6 text-3xl">Who we are</h2>
            <p>
              SOMATRIX was founded by <strong>Bhavesh Kumar</strong> and{" "}
              <strong>Parvez Musharaff</strong>.
            </p>
            <p className="text-sm text-muted">
              NEEDS CONFIRMATION: a short note from the founders, in their own words, will be added
              here.
            </p>
          </div>
          <div className="md:pt-2">
            <PhotoSlot name="founders" tone="clay" />
          </div>
        </div>
      </Section>
      <Section tone="sand">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <p className="max-w-xl text-lg">
            Want to know more about how visits are arranged?{" "}
            <Link href="/how-it-works" className="font-semibold text-sage-700 underline">
              Read how it works
            </Link>
            .
          </p>
          <ButtonLink href={BOOK_HREF}>{BOOK_LABEL}</ButtonLink>
        </div>
      </Section>
    </>
  );
}
