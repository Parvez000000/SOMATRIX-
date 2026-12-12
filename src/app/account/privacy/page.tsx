import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/PageShell";
import { PrivacyRequestForm } from "@/components/site/PrivacyRequestForm";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOrLogin } from "@/server/auth/session";

import { accountDataRequestAction } from "../actions";

export const metadata: Metadata = { title: "Your privacy", robots: { index: false } };

export default function AccountPrivacyPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Privacy />
    </Suspense>
  );
}

async function Privacy() {
  const { session } = await requireRoleOrLogin(["CUSTOMER"]);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Your privacy and your data">
        <p className="mt-2">
          <Link href="/account" className="font-semibold text-sage-700 underline">
            Back to your account
          </Link>
        </p>
        <section aria-labelledby="privacy-download" className="mt-8 max-w-prose space-y-3">
          <h2 id="privacy-download" className="text-2xl">
            Download your data
          </h2>
          <p>
            A file (JSON) with your account details and the requests on this account, including the
            addresses and health details you gave us. Keep it somewhere safe.
          </p>
          <p>
            <a
              href="/account/privacy/export"
              download
              className="font-semibold text-sage-700 underline"
            >
              Download my data
            </a>
          </p>
        </section>
        <section aria-labelledby="privacy-requests" className="mt-10 max-w-2xl space-y-4">
          <h2 id="privacy-requests" className="text-2xl">
            Ask us about your data
          </h2>
          <p className="max-w-prose text-muted">
            Requests go to a SOMATRIX admin, who will contact you. Read how we use your data in our{" "}
            <Link href="/privacy" className="font-semibold text-sage-700 underline">
              Privacy Notice
            </Link>
            .
          </p>
          <PrivacyRequestForm action={accountDataRequestAction} />
        </section>
      </PageShell>
    </>
  );
}
