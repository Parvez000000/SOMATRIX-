"use client";

import { useActionState, useId } from "react";

import { sendContactMessageAction } from "@/app/(public)/contact/actions";
import { BotCheck } from "@/components/forms/BotCheck";
import { Button } from "@/components/ui/Button";
import { Field, fieldDescribedBy, Textarea, TextInput } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { IDLE } from "@/server/auth/formState";

export function ContactForm() {
  const [state, action, pending] = useActionState(sendContactMessageAction, IDLE);
  const id = useId();
  if (state.status === "ok") {
    return (
      <Notice tone="success" title="Message sent" role="status">
        <p>{state.message}</p>
      </Notice>
    );
  }
  const err = state.fieldErrors ?? {};
  const v = state.values ?? {};
  const f = (name: string) => `${id}-${name}`;
  return (
    <form action={action} noValidate className="flex flex-col gap-6">
      {state.status === "error" ? (
        <Notice tone="error" title="Please check the form">
          <p>{state.message}</p>
          {state.requestId ? <p className="text-sm">Reference: {state.requestId}</p> : null}
        </Notice>
      ) : null}
      <Field id={f("name")} label="Your name" error={err.name}>
        <TextInput
          id={f("name")}
          name="name"
          autoComplete="name"
          defaultValue={v.name}
          maxLength={80}
          required
          invalid={Boolean(err.name)}
          describedBy={fieldDescribedBy(f("name"), false, err.name)}
        />
      </Field>
      <Field
        id={f("mobile")}
        label="Mobile number"
        helper="10 digits. Give a mobile number, an email address, or both."
        optional
        error={err.mobile}
      >
        <TextInput
          id={f("mobile")}
          name="mobile"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          defaultValue={v.mobile}
          maxLength={14}
          invalid={Boolean(err.mobile)}
          describedBy={fieldDescribedBy(f("mobile"), true, err.mobile)}
          className="max-w-xs"
        />
      </Field>
      <Field id={f("email")} label="Email address" optional error={err.email}>
        <TextInput
          id={f("email")}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          defaultValue={v.email}
          maxLength={254}
          invalid={Boolean(err.email)}
          describedBy={fieldDescribedBy(f("email"), false, err.email)}
        />
      </Field>
      <Field
        id={f("message")}
        label="Your message"
        helper="Please do not type detailed medical records here. A short description is enough; the team will ask what they need."
        error={err.message}
      >
        <Textarea
          id={f("message")}
          name="message"
          defaultValue={v.message}
          maxLength={1500}
          required
          invalid={Boolean(err.message)}
          describedBy={fieldDescribedBy(f("message"), true, err.message)}
        />
      </Field>
      {/* Honeypot: hidden from people and screen readers; bots tend to fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={f("website")}>Leave this empty</label>
        <input
          id={f("website")}
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </div>
      <BotCheck action="contact" resetSignal={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send message"}
        </Button>
      </div>
    </form>
  );
}
