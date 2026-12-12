import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { STATUS_LABELS, TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import { formatRupees } from "@/lib/utils/money";
import { formatDateLong } from "@/lib/utils/time";
import { requireRoleOrLogin } from "@/server/auth/session";
import { listTrackingForCustomer } from "@/server/repositories/bookings";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default function AccountPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Account />
    </Suspense>
  );
}

async function Account() {
  const { session, actor } = await requireRoleOrLogin(["CUSTOMER"]);
  const list = await listTrackingForCustomer(actor);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Your account">
        <p className="mt-4">
          <Link href="/account/privacy" className="font-semibold text-sage-700 underline">
            Your privacy and your data
          </Link>
        </p>
        <section aria-labelledby="your-requests" className="mt-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 id="your-requests" className="text-2xl">
              Your visit requests
            </h2>
            <ButtonLink href="/book">Book a Home Visit</ButtonLink>
          </div>

          {!list.emailVerified ? (
            <Notice tone="important" title="Please verify your email address">
              <p>
                To keep your requests private, we show them here only after you confirm your email
                address. Use the link we emailed you, or{" "}
                <Link href="/verify-email/resend" className="font-semibold text-sage-700 underline">
                  send a new link
                </Link>
                . Meanwhile you can follow any request on the{" "}
                <Link href="/track" className="font-semibold text-sage-700 underline">
                  Track a request
                </Link>{" "}
                page with its reference and your mobile number.
              </p>
            </Notice>
          ) : list.bookings.length === 0 ? (
            <p className="max-w-prose">
              You have not sent any requests while signed in. Requests sent without signing in can
              be followed on the{" "}
              <Link href="/track" className="font-semibold text-sage-700 underline">
                Track a request
              </Link>{" "}
              page.
            </p>
          ) : (
            <ul className="space-y-4">
              {list.bookings.map((b) => (
                <li key={b.id}>
                  <Link
                    href={`/account/requests/${b.id}`}
                    className="block rounded-md border border-line bg-paper px-5 py-4 hover:border-sage-600"
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-serif text-xl font-semibold tracking-wide">
                        {b.reference}
                      </span>
                      <span className="font-bold text-sage-700">{STATUS_LABELS[b.status]}</span>
                    </span>
                    <span className="mt-1 block">{b.serviceName ?? "Service not chosen yet"}</span>
                    <span className="block text-muted">
                      {formatDateLong(b.preferredDate)}, {TIME_SLOT_LABELS[b.preferredTimeSlot]}
                    </span>
                    {b.pendingCharges.length ? (
                      <span className="mt-2 block font-bold text-warning">
                        Charge to pay:{" "}
                        {b.pendingCharges.map((c) => formatRupees(c.amountPaise)).join(", ")}{" "}
                        (reason shown inside)
                      </span>
                    ) : null}
                    <span className="mt-2 block font-semibold text-sage-700 underline">
                      See progress<span className="sr-only"> of {b.reference}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </PageShell>
    </>
  );
}
