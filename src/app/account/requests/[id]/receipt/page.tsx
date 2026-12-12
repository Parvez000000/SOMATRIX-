import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ReceiptView } from "@/components/site/ReceiptView";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOrLogin } from "@/server/auth/session";
import { BUSINESS_DETAILS } from "@/server/receipts/businessDetails";
import { getReceipt } from "@/server/services/customerVisitService";

export const metadata: Metadata = { title: "Your receipt", robots: { index: false } };

export default function AccountReceiptPage(props: PageProps<"/account/requests/[id]/receipt">) {
  return (
    <Suspense fallback={<Loading />}>
      <Receipt params={props.params} />
    </Suspense>
  );
}

async function Receipt({
  params,
}: {
  params: PageProps<"/account/requests/[id]/receipt">["params"];
}) {
  const { session, actor } = await requireRoleOrLogin(["CUSTOMER"]);
  const { id } = await params;
  const receipt = await getReceipt(actor, { bookingId: id });
  if (!receipt) notFound();
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Your receipt">
        <div className="mt-6">
          <ReceiptView
            receipt={receipt}
            business={BUSINESS_DETAILS}
            pdfHref={`/account/requests/${receipt.bookingId}/receipt/pdf`}
            backLink={
              <Link
                href={`/account/requests/${receipt.bookingId}`}
                className="font-semibold text-sage-700 underline"
              >
                Back to your request
              </Link>
            }
          />
        </div>
      </PageShell>
    </>
  );
}
