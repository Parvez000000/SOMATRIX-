import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage, Placeholder } from "@/components/site/LegalPage";

export const metadata: Metadata = {
  title: "Privacy notice",
  description:
    "What SOMATRIX collects when you ask for a home visit, who sees it, and your choices.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy notice"
      lead="What we collect when you ask for a home visit, who sees it, why, and how to ask us to change or delete it."
    >
      <h2>Who we are</h2>
      <p>
        SOMATRIX arranges home visits by therapy and rehabilitation professionals in Delhi and Delhi
        NCR. Legal entity name and address: <Placeholder>to be added</Placeholder>.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Your name and mobile number, and your email address if you create an account.</li>
        <li>
          If you choose Continue with Google: your name, email address and an account number from
          Google. We do not receive your Google password or anything else from your Google account.
          (NEEDS LEGAL REVIEW)
        </li>
        <li>Who the visit is for: their name and age group.</li>
        <li>The home address, locality, pin code, any landmark and access instructions.</li>
        <li>
          Details about the concern: the service or concern you choose, and anything you choose to
          tell us about it, an existing condition or injury, or accessibility needs.
        </li>
        <li>Your preferred date and time, and the consents you give.</li>
      </ul>
      <p>
        We ask only for what we need to arrange a visit. Please do not send us detailed medical
        records through our forms. Address and health details are stored encrypted.
      </p>

      <h2>Who sees it</h2>
      <ul>
        <li>
          <strong>SOMATRIX representatives</strong>, to call you, check coverage and availability,
          and arrange the visit.
        </li>
        <li>
          <strong>The practitioner assigned to your visit</strong>, only after you agree to us
          sharing your details with them, and only around the time of the visit. Before then they
          see only the service, date and status.
        </li>
        <li>We do not sell your details and we do not use advertising or tracking scripts.</li>
      </ul>

      <h2>Why we use it</h2>
      <p>
        To arrange and carry out the visit you asked for, to contact you about it, to keep records
        of visits and payments, and to keep the service safe (for example, stopping misuse).
      </p>

      <h2>Your consent, and withdrawing it</h2>
      <p>
        We ask for your consent when you send a request, including consent to share details with the
        assigned practitioner. You can withdraw consent at any time by{" "}
        <Link href="/contact">contacting us</Link>. If you withdraw consent to share details with a
        practitioner, we may not be able to arrange the visit.
      </p>

      <h2>Access, correction and erasure</h2>
      <p>
        You can ask to see the details we hold about you, to correct them, or to delete them.{" "}
        <Link href="/contact">Contact us</Link> with your booking reference if you have one. Some
        records may need to be kept for a period required by law:{" "}
        <Placeholder>details to be added</Placeholder>.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Retention periods: <Placeholder>to be decided with legal advice</Placeholder>.
      </p>

      <h2>Grievance officer</h2>
      <p>
        Name and contact details of the grievance officer: <Placeholder>to be added</Placeholder>.
      </p>

      <h2>Changes to this notice</h2>
      <p>
        If we change this notice, we will update this page. Version: draft (NEEDS LEGAL REVIEW).
      </p>
    </LegalPage>
  );
}
