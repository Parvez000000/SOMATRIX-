import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { changeFormsFor } from "@/components/site/changeFormsFor";
import { FeedbackForm } from "@/components/site/FeedbackForm";
import { PageIntro } from "@/components/site/PageIntro";
import { TrackingView } from "@/components/site/TrackingView";
import { TrackLookupForm } from "@/components/site/TrackLookupForm";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { readTrackingGrantCookie } from "@/server/auth/trackingCookie";
import { getTrackingWithGrant } from "@/server/services/bookingService";

import { changeWithGrantAction, feedbackWithGrantAction, forgetTrackingAction } from "./actions";

export const metadata: Metadata = {
  title: "Track a request",
  description: "Follow a SOMATRIX home visit request with its reference and your mobile number.",
  robots: { index: false },
};

export default function TrackPage() {
  return (
    <>
      <PageIntro
        title="Track a request"
        lead={
          <p>
            See where your request has got to. You need the reference shown when you sent it and the
            mobile number you gave.
          </p>
        }
      />
      <Section>
        <div className="max-w-3xl">
          <Suspense fallback={<Loading />}>
            <Tracked />
          </Suspense>
        </div>
      </Section>
    </>
  );
}

async function Tracked() {
  await connection();
  const booking = await getTrackingWithGrant(await readTrackingGrantCookie());
  if (!booking) {
    return (
      <div className="space-y-8">
        <TrackLookupForm />
        <p className="max-w-prose text-muted">
          Have an account? Requests you sent while signed in are also listed in{" "}
          <Link href="/account" className="font-semibold text-sage-700 underline">
            your account
          </Link>
          .
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-10">
      <TrackingView
        booking={booking}
        changeForms={changeFormsFor(booking, changeWithGrantAction, new Date())}
        afterVisit={{
          receiptHref: "/track/receipt",
          receiptPdfHref: "/track/receipt/pdf",
          followUpHref: `/book?followUp=${booking.id}`,
          feedbackForm: <FeedbackForm action={feedbackWithGrantAction} />,
        }}
      />
      <form action={forgetTrackingAction} className="border-t border-line pt-6">
        <p className="mb-3 max-w-prose text-muted">
          For your privacy, this page forgets your request after 30 minutes. On a shared phone or
          computer, close it when you are done.
        </p>
        <Button type="submit" variant="quiet">
          Close this request and look up another
        </Button>
      </form>
    </div>
  );
}
