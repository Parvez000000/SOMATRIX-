"use client";

import { useActionState } from "react";

import { trackLookupAction } from "@/app/(public)/track/actions";
import { BotCheck } from "@/components/forms/BotCheck";
import { Button } from "@/components/ui/Button";
import { Field, fieldDescribedBy, TextInput } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { IDLE } from "@/server/auth/formState";

/** Reference code AND the mobile number used for the request. */
export function TrackLookupForm() {
  const [state, action, pending] = useActionState(trackLookupAction, IDLE);
  return (
    <form action={action} noValidate className="flex max-w-xl flex-col gap-6">
      {state.status === "error" ? (
        <Notice tone="error" title="Not found">
          <p>{state.message}</p>
          {state.requestId ? <p className="text-sm">Reference: {state.requestId}</p> : null}
        </Notice>
      ) : null}
      <Field
        id="track-reference"
        label="Request reference"
        helper="It starts with SOM-, for example SOM-ABCDE-12345. It was shown when you sent the request."
      >
        <TextInput
          id="track-reference"
          name="reference"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          defaultValue={state.values?.reference}
          maxLength={20}
          required
          describedBy={fieldDescribedBy("track-reference", true)}
          className="max-w-sm text-lg tracking-wide uppercase"
        />
      </Field>
      <Field
        id="track-mobile"
        label="Mobile number"
        helper="The 10-digit mobile number you gave in the request."
      >
        <TextInput
          id="track-mobile"
          name="mobile"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={14}
          required
          describedBy={fieldDescribedBy("track-mobile", true)}
          className="max-w-xs"
        />
      </Field>
      <BotCheck action="track" resetSignal={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Looking up…" : "Show my request"}
        </Button>
      </div>
    </form>
  );
}
