"use client";

/**
 * Part 9: ask SOMATRIX for a copy of your data, a correction, deletion, or to
 * stop contacting you. Signed-in customers use it in their account; guests
 * use it on the contact page with a reference and mobile number.
 */
import { useActionState } from "react";

import type { FormAction } from "@/components/forms/Form";
import { Button } from "@/components/ui/Button";
import { Field, fieldDescribedBy, Textarea, TextInput } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { IDLE } from "@/server/auth/formState";

const TYPES = [
  {
    value: "EXPORT",
    label: "Send me a copy of my data",
    help: "We will contact you to arrange it.",
  },
  {
    value: "CORRECTION",
    label: "Correct something you hold about me",
    help: "Tell us below what is wrong and what it should say.",
  },
  {
    value: "DELETE",
    label: "Delete my data",
    help: "We remove names, the mobile number, the address and health details. Some records, such as the reference, dates, amounts paid and charges, must be kept by law (NEEDS LEGAL REVIEW). Open requests are finished or cancelled first.",
  },
  {
    value: "WITHDRAW_CONTACT",
    label: "Stop contacting me",
    help: "We will not call or message you about anything new. We may still need to contact you about a visit that is already arranged.",
  },
] as const;

export function PrivacyRequestForm({
  action,
  guest = false,
}: {
  action: FormAction;
  guest?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  if (state.status === "ok") {
    return (
      <Notice tone="success" title="Request sent" role="status">
        <p>{state.message}</p>
      </Notice>
    );
  }
  const err = state.fieldErrors ?? {};
  const id = guest ? "privacy-guest" : "privacy";
  return (
    <form action={formAction} noValidate className="space-y-6">
      {state.status === "error" && state.message ? (
        <Notice tone="error" title="Could not send">
          <p>{state.message}</p>
          {state.requestId ? <p className="text-sm">Reference: {state.requestId}</p> : null}
        </Notice>
      ) : null}
      {guest ? (
        <>
          <Field
            id={`${id}-reference`}
            label="Request reference"
            helper="Shown when you sent your request, for example SOM-ABCDE-12345."
            error={err.reference}
          >
            <TextInput
              id={`${id}-reference`}
              name="reference"
              autoComplete="off"
              autoCapitalize="characters"
              defaultValue={state.values?.reference}
              invalid={Boolean(err.reference)}
              describedBy={fieldDescribedBy(`${id}-reference`, true, err.reference)}
              className="max-w-sm"
            />
          </Field>
          <Field
            id={`${id}-mobile`}
            label="Mobile number used for that request"
            helper="10 digits."
            error={err.mobile}
          >
            <TextInput
              id={`${id}-mobile`}
              name="mobile"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              invalid={Boolean(err.mobile)}
              describedBy={fieldDescribedBy(`${id}-mobile`, true, err.mobile)}
              className="max-w-sm"
            />
          </Field>
        </>
      ) : null}
      <fieldset className="space-y-3">
        <legend className="font-bold">What would you like us to do?</legend>
        {err.type ? (
          <p id={`${id}-type-error`} className="font-bold text-error">
            Error: {err.type.join(" ")}
          </p>
        ) : null}
        {TYPES.map((t) => (
          <label
            key={t.value}
            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-md border border-line bg-paper px-4 py-3 has-[:checked]:border-sage-600 has-[:checked]:bg-sage-100"
          >
            <input
              type="radio"
              name="type"
              value={t.value}
              defaultChecked={state.values?.type === t.value}
              aria-labelledby={`${id}-${t.value}-label`}
              aria-describedby={[`${id}-${t.value}-help`, err.type ? `${id}-type-error` : null]
                .filter(Boolean)
                .join(" ")}
              className="mt-1 size-6 shrink-0 accent-sage-600"
            />
            <span>
              <span id={`${id}-${t.value}-label`} className="block font-bold">
                {t.label}
              </span>
              <span id={`${id}-${t.value}-help`} className="block text-muted">
                {t.help}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field
        id={`${id}-details`}
        label="Details"
        optional
        helper="Needed for a correction. Please do not type medical records."
        error={err.details}
      >
        <Textarea
          id={`${id}-details`}
          name="details"
          rows={4}
          maxLength={1000}
          defaultValue={state.values?.details}
          invalid={Boolean(err.details)}
          describedBy={fieldDescribedBy(`${id}-details`, true, err.details)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send request"}
      </Button>
    </form>
  );
}
