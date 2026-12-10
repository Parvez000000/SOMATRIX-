import type { Metadata } from "next";

import { ChargeRulesList } from "@/components/site/ChargeRules";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata: Metadata = {
  title: "Cancellation and rescheduling",
  description:
    "When a cancellation or rescheduling charge applies to a SOMATRIX home visit, and when it does not.",
  alternates: { canonical: "/cancellation-policy" },
};

export default function CancellationPolicyPage() {
  return (
    <LegalPage
      title="Cancellation and rescheduling"
      lead="When a charge applies if you cancel or change the time of a visit, and when it does not."
    >
      <h2>The charges</h2>
      <ChargeRulesList />

      <h2>How to cancel or reschedule</h2>
      <p>
        Ask us by phone, through the contact page, or from your request page once it is available.
        You can only ask; a SOMATRIX representative makes the change and tells you whether a charge
        applies. The charge depends on the status of the booking at the moment you ask.
      </p>

      <h2>When SOMATRIX cancels or reschedules</h2>
      <p>
        If we have to cancel or change the time (for example, if no practitioner is available), you
        are never charged.
      </p>

      <h2>Waivers</h2>
      <p>
        In some situations a SOMATRIX administrator may waive a charge. When this happens, the
        reason is recorded.
      </p>

      <h2>Collecting a charge</h2>
      <p>There is no online payment. Any charge is collected by hand, and we will tell you how.</p>
    </LegalPage>
  );
}
