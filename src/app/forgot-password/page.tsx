import type { Metadata } from "next";

import { forgotPasswordAction } from "@/app/_actions/auth";
import { Field, Form } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <AuthShell title="Reset your password">
      <p className="mt-4 max-w-prose">
        Enter the email address you use to sign in. We will send a link to choose a new password.
      </p>
      <Form
        action={forgotPasswordAction}
        submitLabel="Send reset link"
        success={
          <p className="mt-6 rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
            If an account uses this email, we have sent a reset link. It works once and expires in
            30 minutes.
          </p>
        }
      >
        <Field
          name="email"
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
        />
      </Form>
    </AuthShell>
  );
}
