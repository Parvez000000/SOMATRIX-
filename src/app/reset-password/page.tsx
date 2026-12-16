import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { resetPasswordAction } from "@/app/_actions/auth";
import { Field, Form, Hidden } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/PageShell";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <AuthShell title="Choose a new password">
      <Suspense fallback={<Loading />}>
        <ResetForm searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function ResetForm({
  searchParams,
}: {
  searchParams: PageProps<"/reset-password">["searchParams"];
}) {
  const token = (await searchParams).token;
  return (
    <Form
      action={resetPasswordAction}
      submitLabel="Save new password"
      success={
        <p className="mt-6 rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
          Your password has been changed and you have been signed out everywhere.{" "}
          <Link className="underline" href="/login">
            Sign in
          </Link>{" "}
          with your new password.
        </p>
      }
    >
      <Hidden name="token" value={typeof token === "string" ? token.slice(0, 100) : ""} />
      <Field
        name="password"
        label="New password"
        type="password"
        autoComplete="new-password"
        helper="At least 10 characters. A short phrase of a few words is easy to remember and hard to guess."
      />
    </Form>
  );
}
