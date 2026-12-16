import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { verifyEmailAction } from "@/app/_actions/auth";
import { Form, Hidden } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/PageShell";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false } };

/** Opening the link changes nothing (GET is safe); the button confirms. */
export default function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  return (
    <AuthShell title="Confirm your email">
      <Suspense fallback={<Loading />}>
        <VerifyForm searchParams={searchParams} />
      </Suspense>
      <p className="mt-8">
        Link expired?{" "}
        <Link className="text-[#3E5849] underline" href="/verify-email/resend">
          Send a new link
        </Link>
      </p>
    </AuthShell>
  );
}

async function VerifyForm({
  searchParams,
}: {
  searchParams: PageProps<"/verify-email">["searchParams"];
}) {
  const token = (await searchParams).token;
  return (
    <Form
      action={verifyEmailAction}
      submitLabel="Confirm my email"
      success={
        <p className="mt-6 rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
          Thank you. Your email is confirmed. You can now{" "}
          <Link className="underline" href="/login">
            sign in
          </Link>
          .
        </p>
      }
    >
      <Hidden name="token" value={typeof token === "string" ? token.slice(0, 100) : ""} />
    </Form>
  );
}
