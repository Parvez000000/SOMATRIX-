import type { Metadata } from "next";
import Link from "next/link";

import { ContactForm } from "@/components/site/ContactForm";
import { BOOK_HREF } from "@/components/site/nav";
import { supportContact } from "@/components/site/nav";
import { PageIntro } from "@/components/site/PageIntro";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Section";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Contact the SOMATRIX team about home visits in Delhi and Delhi NCR, your area, or an existing request.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  const { phone, email } = supportContact();
  return (
    <>
      <PageIntro
        title="Contact us"
        crumb="Contact"
        lead={
          <p>
            Questions about a visit, your area, or a request you have sent? Write to us and the
            SOMATRIX team will reply.
          </p>
        }
      />
      <Section>
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-20">
          <div className="space-y-8">
            {phone || email ? (
              <div>
                <h2 className="text-2xl">Talk to us</h2>
                <ul className="mt-4 space-y-2">
                  {phone ? (
                    <li>
                      <a
                        href={phone.href}
                        className="inline-flex min-h-11 items-center gap-3 text-lg font-semibold text-sage-700 underline"
                      >
                        <Icon name="phone" className="size-6" />
                        {phone.display}
                      </a>
                    </li>
                  ) : null}
                  {email ? (
                    <li>
                      <a
                        href={email.href}
                        className="inline-flex min-h-11 items-center gap-3 text-lg font-semibold text-sage-700 underline"
                      >
                        <Icon name="mail" className="size-6" />
                        {email.display}
                      </a>
                    </li>
                  ) : null}
                </ul>
              </div>
            ) : null}
            <div>
              <h2 className="text-2xl">To ask for a home visit</h2>
              <p className="mt-3 max-w-prose">
                Please use the{" "}
                <Link href={BOOK_HREF} className="font-semibold text-sage-700 underline">
                  request form
                </Link>
                . It asks for everything our team needs, so we can call you once and arrange it.
              </p>
            </div>
            <Notice tone="important" title="Not an emergency service">
              <p>
                We cannot respond to emergencies. For urgent help, call{" "}
                <a href="tel:112" className="font-bold text-sage-700 underline">
                  112
                </a>
                .
              </p>
            </Notice>
          </div>
          <div className="rounded-lg border border-line bg-paper p-6 sm:p-8">
            <h2 className="text-2xl">Send us a message</h2>
            <p className="mt-2 mb-6 text-muted">All fields are required unless marked optional.</p>
            <ContactForm />
          </div>
        </div>
      </Section>
    </>
  );
}
