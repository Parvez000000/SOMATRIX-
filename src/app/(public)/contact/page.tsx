import type { Metadata } from "next";
import Link from "next/link";

import { ContactForm } from "@/components/site/ContactForm";
import { BOOK_HREF } from "@/components/site/nav";
import { supportContact } from "@/components/site/nav";
import { PageIntro } from "@/components/site/PageIntro";
import { PrivacyRequestForm } from "@/components/site/PrivacyRequestForm";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Section";

import { guestDataRequestAction } from "./actions";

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
      <Section tone="sand" labelledBy="privacy-requests">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-20">
          <div className="max-w-prose space-y-4">
            <h2 id="privacy-requests" className="text-2xl">
              Your data and your privacy
            </h2>
            <p>
              You can ask for a copy of the data we hold about you, ask us to correct it or delete
              it, or ask us to stop contacting you.
            </p>
            <p>
              If you have an account, use{" "}
              <Link href="/account/privacy" className="font-semibold text-sage-700 underline">
                Your privacy
              </Link>{" "}
              in your account. Otherwise, give the reference and mobile number of a request you
              sent, so we know it is you.
            </p>
            <p className="text-muted">
              Read how we use your data in our{" "}
              <Link href="/privacy" className="font-semibold text-sage-700 underline">
                Privacy Notice
              </Link>
              .
            </p>
          </div>
          <div className="rounded-lg border border-line bg-paper p-6 sm:p-8">
            <h3 className="mb-6 text-xl">Send a privacy request</h3>
            <PrivacyRequestForm action={guestDataRequestAction} guest />
          </div>
        </div>
      </Section>
    </>
  );
}
