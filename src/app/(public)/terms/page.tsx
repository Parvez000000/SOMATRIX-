import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage, Placeholder } from "@/components/site/LegalPage";

export const metadata: Metadata = {
  title: "Terms of service",
  description: "The terms for using the SOMATRIX website and asking for a home visit.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      lead="The terms for using this website and asking SOMATRIX to arrange a home visit."
    >
      <h2>What SOMATRIX does</h2>
      <p>
        SOMATRIX takes requests for home visits in Delhi and Delhi NCR, contacts you, and assigns a
        verified practitioner when one is available. Sending a request does not book a visit. A
        visit is booked only when our team confirms it with you.
      </p>

      <h2>Not an emergency service</h2>
      <p>SOMATRIX does not handle emergencies. For urgent help, call 112.</p>

      <h2>What practitioners provide</h2>
      <p>
        Practitioners check whether a home visit is suitable and provide only services within their
        verified qualifications and scope. They do not prescribe medicines. No particular result is
        promised.
      </p>

      <h2>Fees and payment</h2>
      <p>
        The fee is quoted by our team before you confirm. Travel is included. You pay the
        practitioner after the visit, by cash or UPI.
      </p>

      <h2>Cancelling and rescheduling</h2>
      <p>
        See the <Link href="/cancellation-policy">cancellation and rescheduling policy</Link>.
      </p>

      <h2>Your responsibilities</h2>
      <p>
        Give accurate details, keep your phone reachable, and tell us about anything the
        practitioner should know to visit safely.
      </p>

      <h2>Liability, governing law and disputes</h2>
      <p>
        <Placeholder>to be written with legal advice</Placeholder>
      </p>
    </LegalPage>
  );
}
