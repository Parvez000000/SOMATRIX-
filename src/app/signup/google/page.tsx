import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { completeGoogleSignupAction } from "@/app/_actions/auth";
import { Checkbox, Field, Form } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/PageShell";
import { readSignupCookie } from "@/server/auth/googleCookies";
import { io } from "next/cache";

export const metadata: Metadata = {
  title: "Finish creating your account",
  robots: { index: false },
};

export default function GoogleSignupPage() {
  return (
    <AuthShell title="Finish creating your account">
      <Suspense fallback={<Loading />}>
        <GoogleSignup />
      </Suspense>
    </AuthShell>
  );
}

async function GoogleSignup() {
  await io();
  const pending = await readSignupCookie();
  if (!pending) {
    return (
      <div className="mt-6 max-w-prose">
        <p>
          This sign-up has timed out, or was started in another browser. Please start again from the
          sign-in page.
        </p>
        <p className="mt-4">
          <Link className="text-[#3E5849] underline" href="/login">
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }
  return (
    <>
      <p className="mt-4 max-w-prose">
        Google has confirmed your email address <strong>{pending.email}</strong>. One more step and
        your SOMATRIX customer account is ready.
      </p>
      <Form action={completeGoogleSignupAction} submitLabel="Create account">
        <Field name="name" label="Your name" autoComplete="name" defaultValue={pending.name} />
        <Field
          name="mobile"
          label="Mobile number"
          type="tel"
          autoComplete="tel-national"
          inputMode="numeric"
          required={false}
          helper="10-digit Indian mobile number, for example 98XXXXXXXX. You can also give it when you book."
        />
        <Checkbox
          name="privacyConsent"
          label={
            <>
              I have read the{" "}
              <Link className="text-[#3E5849] underline" href="/privacy">
                privacy notice
              </Link>{" "}
              and agree to SOMATRIX storing these details to run my account.
            </>
          }
        />
      </Form>
      <p className="mt-8 max-w-prose text-[#596459]">
        Changed your mind? Simply leave this page. Nothing is saved until you press Create account.
      </p>
    </>
  );
}
