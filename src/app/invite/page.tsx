import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";

import { acceptInvitationAction } from "@/app/_actions/auth";
import { Field, Form, Hidden } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/PageShell";
import { previewInvitation } from "@/server/repositories/staff";

export const metadata: Metadata = { title: "Accept your invitation", robots: { index: false } };

const ROLE_LABEL = {
  ADMIN: "Administrator",
  REPRESENTATIVE: "Representative",
  PRACTITIONER: "Practitioner",
} as const;

export default function InvitePage({ searchParams }: PageProps<"/invite">) {
  return (
    <AuthShell title="Accept your invitation">
      <Suspense fallback={<Loading />}>
        <Accept searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function Accept({ searchParams }: { searchParams: PageProps<"/invite">["searchParams"] }) {
  const raw = (await searchParams).token;
  const token = typeof raw === "string" ? raw.slice(0, 100) : "";
  await io(); // the check below reads the current time
  const invitation = await previewInvitation(token);
  if (!invitation) {
    return (
      <p className="mt-6 max-w-prose">
        This invitation link has expired or has already been used. Please ask the SOMATRIX
        administrator who invited you to send a new one.
      </p>
    );
  }
  return (
    <>
      <p className="mt-4 max-w-prose">
        Hello {invitation.name}. You have been invited as{" "}
        <strong>{ROLE_LABEL[invitation.role]}</strong> with the email {invitation.email}. Choose a
        password to finish setting up your account.
      </p>
      <Form
        action={acceptInvitationAction}
        submitLabel="Set password"
        success={
          <p className="mt-6 rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
            Your account is ready.{" "}
            <Link className="underline" href="/login">
              Sign in
            </Link>
            {invitation.role === "PRACTITIONER"
              ? "."
              : ". You will then set up two-step verification with an authenticator app."}
          </p>
        }
      >
        <Hidden name="token" value={token} />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          helper="At least 10 characters. A short phrase of a few words is easy to remember and hard to guess."
        />
      </Form>
    </>
  );
}
