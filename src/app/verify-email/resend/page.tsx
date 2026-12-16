import type { Metadata } from "next";

import { resendVerificationAction } from "@/app/_actions/auth";
import { Field, Form } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";

export const metadata: Metadata = { title: "Send a new confirmation link" };

export default function ResendVerificationPage() {
  return (
    <AuthShell title="Send a new confirmation link">
      <Form
        action={resendVerificationAction}
        submitLabel="Send link"
        success={
          <p className="mt-6 rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
            If an unconfirmed account uses this email, we have sent a new link. It expires in 24
            hours.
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
