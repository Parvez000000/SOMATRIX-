import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { changeFormsFor } from "@/components/site/changeFormsFor";
import { FeedbackForm } from "@/components/site/FeedbackForm";
import { TrackingView } from "@/components/site/TrackingView";
import { requireRoleOrLogin } from "@/server/auth/session";
import { getTrackingForCustomer } from "@/server/repositories/bookings";

import { customerChangeAction, customerFeedbackAction } from "../../actions";

export const metadata: Metadata = { title: "Your request", robots: { index: false } };

export default function AccountRequestPage(props: PageProps<"/account/requests/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Request params={props.params} />
    </Suspense>
  );
}

async function Request({ params }: { params: PageProps<"/account/requests/[id]">["params"] }) {
  const { session, actor } = await requireRoleOrLogin(["CUSTOMER"]);
  const { id } = await params;
  const booking = await getTrackingForCustomer(actor, id);
  if (!booking) notFound();
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Your request">
        <p className="mt-2">
          <Link href="/account" className="font-semibold text-sage-700 underline">
            Back to your requests
          </Link>
        </p>
        <div className="mt-8">
          <TrackingView
            booking={booking}
            changeForms={changeFormsFor(booking, customerChangeAction, new Date(), booking.id)}
            afterVisit={{
              receiptHref: `/account/requests/${booking.id}/receipt`,
              receiptPdfHref: `/account/requests/${booking.id}/receipt/pdf`,
              followUpHref: `/book?followUp=${booking.id}`,
              feedbackForm: <FeedbackForm action={customerFeedbackAction} bookingId={booking.id} />,
            }}
          />
        </div>
      </PageShell>
    </>
  );
}
