import type { Metadata } from "next";

import { LegalPage } from "@/components/site/LegalPage";

export const metadata: Metadata = {
  title: "How we verify practitioners",
  description: "The checks SOMATRIX makes before a practitioner can be assigned to a home visit.",
  alternates: { canonical: "/practitioner-verification" },
};

export default function PractitionerVerificationPage() {
  return (
    <LegalPage
      title="How we verify practitioners"
      lead="The checks we make before a practitioner can be sent to anyone's home, and how we keep them up to date."
    >
      <h2>Before a practitioner can be assigned</h2>
      <ul>
        <li>
          <strong>Identity:</strong> we verify who they are.
        </li>
        <li>
          <strong>Qualifications:</strong> we check the qualifications they hold.
        </li>
        <li>
          <strong>Registration:</strong> where a registration applies to their profession, we check
          it is current.
        </li>
        <li>
          <strong>Training:</strong> for services that need specific training, we check it before
          approving them for that service.
        </li>
        <li>
          <strong>Approved services:</strong> each practitioner is approved service by service, and
          only within their lawful scope.
        </li>
      </ul>

      <h2>Every time we assign a visit</h2>
      <p>A practitioner can be assigned only if all of these are true:</p>
      <ul>
        <li>their account is active and their identity is verified;</li>
        <li>they are approved for the service, and the approval has not been withdrawn;</li>
        <li>they cover the pin code of the visit;</li>
        <li>none of their required credentials has expired;</li>
        <li>they do not already have a visit at an overlapping time.</li>
      </ul>

      <h2>What you see</h2>
      <p>
        Before you confirm, you see the practitioner&rsquo;s name and their titles and credentials
        exactly as we verified them.
      </p>

      <h2>Services with extra conditions</h2>
      <p>
        Some services are listed only when at least one verified practitioner is approved for them,
        within their lawful scope and after the required training and suitability checks.
      </p>
    </LegalPage>
  );
}
