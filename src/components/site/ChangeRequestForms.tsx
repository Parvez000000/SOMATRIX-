"use client";

/**
 * "Ask to cancel" and "Ask to change the time" on a tracking page. Each sends
 * a request to the SOMATRIX team; nothing changes on the booking until a
 * representative applies it. The charge shown is worked out on the server
 * from the booking's status right now.
 */
import { useActionState } from "react";

import type { FormAction } from "@/components/forms/Form";
import { Button } from "@/components/ui/Button";
import { Field, fieldDescribedBy, TextInput } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import { IDLE } from "@/server/auth/formState";

export interface ChangeRequestFormsProps {
  action: FormAction;
  /** Only for signed-in customers (their own booking); guests use the tracking grant. */
  bookingId?: string;
  /** "Rs. 100" or null when no charge applies now. */
  cancelCharge: string | null;
  rescheduleCharge: string | null;
  cancelOpen: boolean;
  rescheduleOpen: boolean;
  dateMin: string;
  dateMax: string;
}

function ChargeNote({ charge }: { charge: string | null }) {
  return charge ? (
    <Notice tone="warning" title={`A charge of ${charge} may apply`}>
      <p>
        Your visit is already confirmed, so the charge applies under our rules. A member of our team
        will explain it when they contact you. NEEDS CONFIRMATION: charge rules awaiting the
        founders&rsquo; confirmation.
      </p>
    </Notice>
  ) : (
    <p>No charge applies at this stage.</p>
  );
}

export function ChangeRequestForms(props: ChangeRequestFormsProps) {
  return (
    <section aria-labelledby="track-change" className="space-y-4">
      <h2 id="track-change" className="text-2xl">
        Need to cancel or change the time?
      </h2>
      <p className="max-w-prose text-muted">
        Send us a request and a SOMATRIX representative will contact you and make the change.
      </p>
      <div className="space-y-4">
        {props.rescheduleOpen ? null : <RescheduleForm {...props} />}
        {props.cancelOpen ? null : <CancelForm {...props} />}
      </div>
    </section>
  );
}

function Sent({ message }: { message?: string }) {
  return (
    <Notice tone="success" title="Request sent" role="status">
      <p>{message}</p>
    </Notice>
  );
}

function ErrorBox({ message, requestId }: { message?: string; requestId?: string }) {
  return (
    <Notice tone="error" title="Could not send">
      <p>{message}</p>
      {requestId ? <p className="text-sm">Reference: {requestId}</p> : null}
    </Notice>
  );
}

function CancelForm({ action, bookingId, cancelCharge }: ChangeRequestFormsProps) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  if (state.status === "ok") return <Sent message={state.message} />;
  return (
    <details className="rounded-md border border-line bg-paper px-4 py-2 sm:px-5">
      <summary className="flex min-h-12 cursor-pointer items-center font-bold text-sage-700">
        Ask to cancel
      </summary>
      <form action={formAction} className="space-y-4 pt-2 pb-4">
        {state.status === "error" ? <ErrorBox {...state} /> : null}
        <input type="hidden" name="type" value="CANCEL" />
        {bookingId ? <input type="hidden" name="bookingId" value={bookingId} /> : null}
        <ChargeNote charge={cancelCharge} />
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Sending…" : "Send cancellation request"}
        </Button>
      </form>
    </details>
  );
}

function RescheduleForm({
  action,
  bookingId,
  rescheduleCharge,
  dateMin,
  dateMax,
}: ChangeRequestFormsProps) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  if (state.status === "ok") return <Sent message={state.message} />;
  const err = state.fieldErrors ?? {};
  return (
    <details className="rounded-md border border-line bg-paper px-4 py-2 sm:px-5">
      <summary className="flex min-h-12 cursor-pointer items-center font-bold text-sage-700">
        Ask to change the date or time
      </summary>
      <form action={formAction} noValidate className="space-y-5 pt-2 pb-4">
        {state.status === "error" ? <ErrorBox {...state} /> : null}
        <input type="hidden" name="type" value="RESCHEDULE" />
        {bookingId ? <input type="hidden" name="bookingId" value={bookingId} /> : null}
        <Field id="change-newDate" label="New preferred date" error={err.newDate}>
          <TextInput
            id="change-newDate"
            name="newDate"
            type="date"
            min={dateMin}
            max={dateMax}
            defaultValue={state.values?.newDate}
            required
            invalid={Boolean(err.newDate)}
            describedBy={fieldDescribedBy("change-newDate", false, err.newDate)}
            className="max-w-xs"
          />
        </Field>
        <fieldset className="space-y-3">
          <legend className="font-bold">New preferred time of day</legend>
          {err.newTimeSlot ? (
            <p className="font-bold text-error">Error: {err.newTimeSlot.join(" ")}</p>
          ) : null}
          {(Object.keys(TIME_SLOT_LABELS) as (keyof typeof TIME_SLOT_LABELS)[]).map((slot) => (
            <label
              key={slot}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line px-4 has-[:checked]:border-sage-600 has-[:checked]:bg-sage-100"
            >
              <input
                type="radio"
                name="newTimeSlot"
                value={slot}
                defaultChecked={state.values?.newTimeSlot === slot}
                className="size-6 accent-sage-600"
              />
              {TIME_SLOT_LABELS[slot]}
            </label>
          ))}
        </fieldset>
        <ChargeNote charge={rescheduleCharge} />
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Sending…" : "Send request to change the time"}
        </Button>
      </form>
    </details>
  );
}
