import type { Metadata } from "next";
import Link from "next/link";

import { supportContact } from "@/components/site/nav";
import { PageIntro } from "@/components/site/PageIntro";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Section";

export const metadata: Metadata = {
  title: "Book a Home Visit",
  description: "Ask SOMATRIX for a home visit in Delhi and Delhi NCR.",
  robots: { index: false },
};

/** Interim page. The request form is built in Part 6. */
export default function BookPage() {
  const { phone } = supportContact();
  return (
    <>
      <PageIntro title="Book a Home Visit" lead={<p>The online request form is not open yet.</p>} />
      <Section>
        <div className="max-w-prose space-y-6">
          <p>
            Until it opens, please{" "}
            <Link href="/contact" className="font-semibold text-sage-700 underline">
              send us a message
            </Link>{" "}
            {phone ? "or call us " : ""}and tell us what you need and your pin code. Our team will
            contact you.
          </p>
          <div className="flex flex-wrap gap-4">
            <ButtonLink href="/contact">Contact us</ButtonLink>
            {phone ? (
              <ButtonLink href={phone.href} variant="secondary" icon="phone">
                Call {phone.display}
              </ButtonLink>
            ) : null}
          </div>
          <Notice tone="important" title="Not an emergency service">
            <p>
              For urgent help, call{" "}
              <a href="tel:112" className="font-bold text-sage-700 underline">
                112
              </a>
              .
            </p>
          </Notice>
        </div>
      </Section>
    </>
  );
}
