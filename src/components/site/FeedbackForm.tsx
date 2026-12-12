"use client";

/**
 * Part 9: a rating from 1 to 5 and an optional comment, once per completed
 * visit. Seen only by SOMATRIX admins; never published on the site.
 */
import { useActionState } from "react";

import type { FormAction } from "@/components/forms/Form";
import { Button } from "@/components/ui/Button";
import { Field, fieldDescribedBy, Textarea } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { IDLE } from "@/server/auth/formState";

const RATINGS = [
  { value: "5", label: "Very good" },
  { value: "4", label: "Good" },
  { value: "3", label: "All right" },
  { value: "2", label: "Poor" },
  { value: "1", label: "Very poor" },
] as const;

export function FeedbackForm({ action, bookingId }: { action: FormAction; bookingId?: string }) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  if (state.status === "ok") {
    return (
      <Notice tone="success" title="Thank you for your feedback" role="status">
        <p>{state.message}</p>
      </Notice>
    );
  }
  const err = state.fieldErrors ?? {};
  return (
    <form action={formAction} noValidate className="space-y-5">
      {state.status === "error" && state.message ? (
        <Notice tone="error" title="Could not send">
          <p>{state.message}</p>
          {state.requestId ? <p className="text-sm">Reference: {state.requestId}</p> : null}
        </Notice>
      ) : null}
      {bookingId ? <input type="hidden" name="bookingId" value={bookingId} /> : null}
      <fieldset className="space-y-3">
        <legend className="font-bold">How was your visit?</legend>
        {err.rating ? (
          <p id="feedback-rating-error" className="font-bold text-error">
            Error: {err.rating.join(" ")}
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-5">
          {RATINGS.map((r) => (
            <label
              key={r.value}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line bg-paper px-4 has-[:checked]:border-sage-600 has-[:checked]:bg-sage-100 sm:flex-col sm:justify-center sm:gap-1 sm:px-2 sm:py-2 sm:text-center"
            >
              <input
                type="radio"
                name="rating"
                value={r.value}
                defaultChecked={state.values?.rating === r.value}
                aria-describedby={err.rating ? "feedback-rating-error" : undefined}
                className="size-6 accent-sage-600"
              />
              <span>
                <span className="font-bold">{r.value}</span> {r.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field
        id="feedback-comment"
        label="Anything you would like to tell us?"
        optional
        helper="Only the SOMATRIX team reads this. Please do not include medical details."
        error={err.comment}
      >
        <Textarea
          id="feedback-comment"
          name="comment"
          rows={4}
          maxLength={1000}
          defaultValue={state.values?.comment}
          invalid={Boolean(err.comment)}
          describedBy={fieldDescribedBy("feedback-comment", true, err.comment)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send feedback"}
      </Button>
    </form>
  );
}
