import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { PageIntro } from "@/components/site/PageIntro";
import { UrgentHelp } from "@/components/site/UrgentHelp";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Section";
import { getActor } from "@/server/auth/session";
import { readTrackingGrantCookie } from "@/server/auth/trackingCookie";
import { getTrackingWithGrant } from "@/server/services/bookingService";

export const metadata: Metadata = {
  title: "Request received",
  robots: { index: false },
};

/**
 * Shown after a request is sent. It must never call the request confirmed and
 * never promise a callback time (CLAUDE.md "Booking flow" step 4).
 */
export default function RequestReceivedPage() {
  return (
    <>
      <PageIntro title="Request received" crumb="Request received" />
      <Section>
        <div className="max-w-3xl">
          <Suspense fallback={<Loading />}>
            <Received />
          </Suspense>
        </div>
      </Section>
    </>
  );
}

async function Received() {
  await connection();
  const [booking, actor] = await Promise.all([
    getTrackingWithGrant(await readTrackingGrantCookie()),
    getActor(),
  ]);
  const signedIn = actor.kind === "user" && actor.role === "CUSTOMER";
  return (
    <div className="space-y-10">
      <Notice tone="success" title="Request received" role="status">
        <p className="text-lg">
          Request received. A SOMATRIX representative will contact you. This is not a confirmed
          visit yet.
        </p>
      </Notice>

      {booking ? (
        <div className="rounded-md border border-line bg-paper px-5 py-5 sm:px-6">
          <p className="text-muted">Your reference</p>
          <p
            className="mt-1 font-serif text-2xl font-semibold tracking-wide whitespace-nowrap sm:text-3xl"
            data-testid="reference"
          >
            {booking.reference}
          </p>
          <p className="mt-3 max-w-prose">
            Please write it down or take a screenshot. With your mobile number, it lets you follow
            your request on the{" "}
            <Link href="/track" className="font-semibold text-sage-700 underline">
              Track a request
            </Link>{" "}
            page.
          </p>
        </div>
      ) : (
        <p className="max-w-prose">
          If you have just sent a request, use the reference shown to you and your mobile number on
          the{" "}
          <Link href="/track" className="font-semibold text-sage-700 underline">
            Track a request
          </Link>{" "}
          page.
        </p>
      )}

      <section aria-labelledby="next-steps" className="space-y-4">
        <h2 id="next-steps" className="text-2xl">
          What happens next
        </h2>
        <ol className="list-decimal space-y-3 pl-6 marker:font-bold marker:text-clay-700">
          <li>
            A SOMATRIX representative calls you on the mobile number you gave, to understand what
            you need and check the details.
          </li>
          <li>
            They check that we can visit at the time you asked and tell you the fee. Travel is
            included in the fee.
          </li>
          <li>
            When a suitable verified practitioner is available, the representative tells you their
            name and verified qualifications. You decide whether to go ahead.
          </li>
          <li>
            Only after you agree does the team book the visit. You then get the practitioner&rsquo;s
            name, the arrival window, the fee and how to pay: you pay the practitioner after the
            visit.
          </li>
        </ol>
        <p className="max-w-prose text-muted">
          If you need to cancel or change the time, you can ask on the Track page. Charges apply
          only in the cases explained in our{" "}
          <Link href="/cancellation-policy" className="font-semibold text-sage-700 underline">
            cancellation policy
          </Link>
          .
        </p>
      </section>

      <UrgentHelp />

      <div className="flex flex-wrap gap-4">
        <ButtonLink href="/track">Track this request</ButtonLink>
        {signedIn ? (
          <ButtonLink href="/account" variant="secondary">
            Go to your account
          </ButtonLink>
        ) : (
          <ButtonLink href="/" variant="secondary">
            Back to the home page
          </ButtonLink>
        )}
      </div>
    </div>
  );
}
