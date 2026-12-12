"use client";

/**
 * Holds the enrolment form's state above the server-rendered page, so the
 * one-time recovery codes stay on screen after the page refreshes (2FA is
 * on by then and the server renders the `done` variant).
 */
import Link from "next/link";
import { useActionState } from "react";

import { confirmEnrolmentAction } from "@/app/_actions/auth";
import { Field, FormView, RecoveryCodes } from "@/components/forms/Form";
import { IDLE } from "@/server/auth/formState";

export function EnrolmentPanel(
  props: { done: true } | { done: false; qrDataUrl: string; secret: string; required: boolean },
) {
  const [state, formAction, pending] = useActionState(confirmEnrolmentAction, IDLE);
  if (state.recoveryCodes) return <RecoveryCodes codes={state.recoveryCodes} />;
  if (props.done) {
    return (
      <p className="mt-6">
        Two-step verification is on.{" "}
        <Link className="text-[#3E5849] underline" href="/login/continue">
          Continue
        </Link>
      </p>
    );
  }
  return (
    <>
      <p className="mt-4 max-w-prose">
        {props.required
          ? "Your role needs two-step verification before you can continue. "
          : "Two-step verification adds a code from your phone when you sign in. "}
        Install an authenticator app on your phone (for example Google Authenticator or Microsoft
        Authenticator), then scan this code.
      </p>
      <div className="mt-6 inline-block rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-3">
        {/* A data URL made on the server; next/image adds nothing for it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={props.qrDataUrl.startsWith("data:image/svg+xml;base64,") ? props.qrDataUrl : ""}
          alt="QR code for your authenticator app"
          width={220}
          height={220}
        />
      </div>
      <p className="mt-4 max-w-prose">
        Cannot scan? Type this key into the app instead:{" "}
        <code className="font-mono text-lg break-all">{props.secret}</code>
      </p>
      <FormView
        state={state}
        formAction={formAction}
        pending={pending}
        submitLabel="Turn on two-step verification"
      >
        <Field
          name="code"
          label="6-digit code from the app"
          autoComplete="one-time-code"
          inputMode="numeric"
        />
      </FormView>
    </>
  );
}
