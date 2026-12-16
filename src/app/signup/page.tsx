import type { Metadata } from "next";
import Link from "next/link";

import { signupAction } from "@/app/_actions/auth";
import { GoogleSignInButton } from "@/components/auth/GoogleSignIn";
import { Checkbox, Field, Form, FormBotCheck } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";

export const metadata: Metadata = { title: "Create a customer account" };

export default function SignupPage() {
  return (
    <AuthShell title="Create a customer account">
      <p className="mt-4 max-w-prose">
        An account is optional. You can book a home visit without one. With an account you can see
        your requests in one place.
      </p>
      <GoogleSignInButton intro="Quickest: use your Google account. No new password to remember." />
      <h2 className="mt-10 text-2xl font-semibold">Or create an account with your email</h2>
      <Form
        action={signupAction}
        submitLabel="Create account"
        success={
          <div className="mt-6 max-w-prose rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
            <p>
              <strong>Please check your email.</strong> If this address can be used for a new
              account, we have sent a link to confirm it. The link expires in 24 hours.
            </p>
          </div>
        }
      >
        <Field name="name" label="Your name" autoComplete="name" />
        <Field
          name="email"
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
        />
        <Field
          name="mobile"
          label="Mobile number"
          type="tel"
          autoComplete="tel-national"
          inputMode="numeric"
          helper="10-digit Indian mobile number, for example 98XXXXXXXX."
        />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          helper="At least 10 characters. A short phrase of a few words is easy to remember and hard to guess."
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
        <FormBotCheck action="signup" />
      </Form>
      <p className="mt-8">
        Already have an account?{" "}
        <Link className="text-[#3E5849] underline" href="/login">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
