import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { logoutAction, mfaChallengeAction } from "@/app/_actions/auth";
import { Field, Form } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/PageShell";
import { homePathFor } from "@/server/auth/gate";
import { getSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "Two-step verification", robots: { index: false } };

export default function MfaChallengePage() {
  return (
    <AuthShell title="Two-step verification">
      <Suspense fallback={<Loading />}>
        <Challenge />
      </Suspense>
    </AuthShell>
  );
}

async function Challenge() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.stage === "ACTIVE") redirect(homePathFor(session.role));
  if (session.stage === "MFA_ENROLMENT") redirect("/login/setup-2fa");
  return (
    <>
      <p className="mt-4 max-w-prose">
        Open your authenticator app and enter the 6-digit code for SOMATRIX. If you do not have your
        phone, enter one of your recovery codes instead.
      </p>
      <Form action={mfaChallengeAction} submitLabel="Continue">
        <Field
          name="code"
          label="Code"
          autoComplete="one-time-code"
          inputMode="text"
          helper="6 digits from the app, or a recovery code like ABCDE-12345."
        />
      </Form>
      <form action={logoutAction} className="mt-6">
        <button type="submit" className="min-h-11 text-[#3E5849] underline">
          Cancel and sign out
        </button>
      </form>
    </>
  );
}
