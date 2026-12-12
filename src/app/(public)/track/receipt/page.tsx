import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { PageIntro } from "@/components/site/PageIntro";
import { ReceiptView } from "@/components/site/ReceiptView";
import { Section } from "@/components/ui/Section";
import { getActor } from "@/server/auth/session";
import { readTrackingGrantCookie } from "@/server/auth/trackingCookie";
import { BUSINESS_DETAILS } from "@/server/receipts/businessDetails";
import { getReceipt } from "@/server/services/customerVisitService";

export const metadata: Metadata = { title: "Your receipt", robots: { index: false } };

export default function TrackReceiptPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Receipt />
    </Suspense>
  );
}

async function Receipt() {
  await connection();
  const receipt = await getReceipt(await getActor(), { grant: await readTrackingGrantCookie() });
  if (!receipt) {
    return (
      <>
        <PageIntro title="Receipt not found" lead={<p>We could not find a receipt to show.</p>} />
        <Section>
          <p className="max-w-prose">
            For your privacy, receipts are shown only for 30 minutes after you look up your request.
            Please{" "}
            <Link href="/track" className="font-semibold text-sage-700 underline">
              look up your request again
            </Link>{" "}
            with its reference and your mobile number. A receipt is available once a visit is
            completed and the payment is recorded.
          </p>
        </Section>
      </>
    );
  }
  return (
    <>
      <div data-print-hide>
        <PageIntro
          title="Your receipt"
          lead={<p>For the visit with reference {receipt.reference}.</p>}
        />
      </div>
      <Section>
        <ReceiptView
          receipt={receipt}
          business={BUSINESS_DETAILS}
          pdfHref="/track/receipt/pdf"
          backLink={
            <Link href="/track" className="font-semibold text-sage-700 underline">
              Back to your request
            </Link>
          }
        />
      </Section>
    </>
  );
}
