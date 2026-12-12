"use client";

/**
 * The visit request form: three short steps. What the customer typed is kept
 * between steps (hidden fields), and every step is checked on the server
 * before moving on. The browser checks below are only for convenience.
 */
import { CSRF_HEADER, CSRF_HEADER_VALUE } from "@/lib/security/sameOrigin";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BotCheck } from "@/components/forms/BotCheck";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { bookingStepAction } from "@/app/(public)/book/actions";
import { type BookingFormState, INITIAL_BOOKING_STATE } from "@/app/(public)/book/formState";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, fieldDescribedBy, Textarea, TextInput } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { AGE_BAND_LABELS, TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import {
  FORM_VALUE_FIELDS,
  type FormValues,
  NOT_SURE,
  STEP1_FIELDS,
  STEP2_FIELDS,
  STEP3_FIELDS,
} from "@/server/bookings/requestForm";
import {
  ACCESS_INSTRUCTIONS_MAX,
  ACCESSIBILITY_TEXT_MAX,
  CONCERN_TEXT_MAX,
  CONDITION_TEXT_MAX,
  ADDRESS_MAX,
  LANDMARK_MAX,
  LOCALITY_MAX,
  NAME_MAX,
} from "@/server/bookings/requestSchema";

import { UrgentHelp } from "./UrgentHelp";

export interface BookingFormProps {
  services: { id: string; name: string; description: string }[];
  concerns: { id: string; label: string }[];
  dateMin: string;
  dateMax: string;
  charges: { cancel: string; reschedule: string; fromStatus: string };
  signedIn: boolean;
  /** Part 9: the completed booking this request follows up (checked again on the server). */
  followUpOf?: string;
  /** Part 9: values filled in from that booking. */
  initialValues?: FormValues;
}

const STEP_TITLES = ["What you need", "Where and when", "About you"] as const;
const STEP_FIELDS = [STEP1_FIELDS, STEP2_FIELDS, STEP3_FIELDS] as const;

const FIELD_LABELS: Record<string, string> = {
  need: "What you need",
  addressLine: "Full address",
  locality: "Locality",
  pinCode: "Pin code",
  landmark: "Landmark",
  accessInstructions: "How to reach the door",
  preferredDate: "Preferred date",
  preferredTimeSlot: "Preferred time",
  contactName: "Your name",
  contactMobile: "Mobile number",
  bookingFor: "Who the visit is for",
  patientName: "Their name",
  patientAgeBand: "Age group",
  guardianDeclaration: "Parent or guardian",
  concernText: "Short description",
  existingCondition: "Existing condition or injury",
  accessibilityNeeds: "Accessibility needs",
  contactConsent: "Permission to contact you",
  emergencyAcknowledged: "Not an emergency service",
};

export function BookingForm(props: BookingFormProps) {
  const [state, action, pending] = useActionState(
    bookingStepAction,
    props.initialValues
      ? { ...INITIAL_BOOKING_STATE, values: props.initialValues }
      : INITIAL_BOOKING_STATE,
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const router = useRouter();

  useEffect(() => {
    if (state.sent) router.push("/book/received");
  }, [state.sent, state.seq, router]);

  // Move focus to the step heading after each answer, so screen reader and
  // keyboard users start at the top of the new step (or of the errors).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [state.seq]);

  if (state.sent) {
    return (
      <Notice tone="success" title="Request received" role="status">
        <p>Opening your reference…</p>
      </Notice>
    );
  }

  const visible = STEP_FIELDS[state.step - 1] as readonly string[];
  const errors = state.fieldErrors ?? {};
  const errorKeys = Object.keys(errors).filter((k) => visible.includes(k));

  return (
    <div className="space-y-8">
      <ol className="grid grid-cols-3 gap-2 text-sm sm:text-base" aria-label="Steps">
        {STEP_TITLES.map((title, i) => {
          const n = i + 1;
          const current = n === state.step;
          const done = n < state.step;
          return (
            <li
              key={title}
              aria-current={current ? "step" : undefined}
              className={
                "rounded-md border px-3 py-2 " +
                (current
                  ? "border-sage-600 bg-sage-100 font-bold text-ink"
                  : done
                    ? "border-line bg-paper text-ink"
                    : "border-line bg-cream text-muted")
              }
            >
              <span className="block">Step {n}</span>
              <span className="block">{title}</span>
              {done ? <span className="sr-only"> (done)</span> : null}
            </li>
          );
        })}
      </ol>

      <form action={action} noValidate className="space-y-8">
        <h2 ref={headingRef} tabIndex={-1} className="text-3xl focus:outline-none">
          Step {state.step} of 3: {STEP_TITLES[state.step - 1]}
        </h2>

        {state.message || errorKeys.length ? (
          <Notice tone="error" title="Please check the details below">
            {state.message ? <p>{state.message}</p> : null}
            {errorKeys.length ? (
              <ul className="list-disc pl-6">
                {errorKeys.map((k) => (
                  <li key={k}>
                    <a href={`#book-${k}`} className="font-semibold text-sage-700 underline">
                      {FIELD_LABELS[k] ?? k}
                    </a>
                    : {errors[k]?.[0]}
                  </li>
                ))}
              </ul>
            ) : null}
            {state.requestId ? <p className="text-sm">Reference: {state.requestId}</p> : null}
          </Notice>
        ) : null}

        <input type="hidden" name="step" value={String(state.step)} />
        {props.followUpOf && !state.sent ? (
          <input type="hidden" name="followUpOf" value={props.followUpOf} />
        ) : null}
        <HiddenValues values={state.values} visible={visible} />

        <div key={state.seq} className="space-y-8">
          {state.step === 1 ? <StepNeed {...props} state={state} /> : null}
          {state.step === 2 ? <StepWhereWhen {...props} state={state} /> : null}
          {state.step === 3 ? <StepAboutYou {...props} state={state} /> : null}
        </div>

        {state.step === 3 ? <BotCheck action="booking" resetSignal={state.seq} /> : null}

        <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6">
          {state.step < 3 ? (
            <Button type="submit" name="intent" value="next" disabled={pending}>
              {pending ? "Checking…" : "Continue"}
            </Button>
          ) : (
            <Button type="submit" name="intent" value="submit" disabled={pending}>
              {pending ? "Sending…" : "Send request"}
            </Button>
          )}
          {state.step > 1 ? (
            <Button
              type="submit"
              name="intent"
              value="back"
              variant="secondary"
              formNoValidate
              disabled={pending}
            >
              Back
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

/** Answers from the other steps, carried along so nothing is lost. */
function HiddenValues({ values, visible }: { values: FormValues; visible: readonly string[] }) {
  return (
    <>
      {FORM_VALUE_FIELDS.filter((k) => !visible.includes(k)).map((k) =>
        values[k] ? <input key={k} type="hidden" name={k} value={values[k]} /> : null,
      )}
    </>
  );
}

type StepProps = BookingFormProps & { state: BookingFormState };

// ------------------------------------------------------------------ step 1

function RadioCard({
  id,
  name,
  value,
  checked,
  label,
  description,
  describedBy,
}: {
  id: string;
  name: string;
  value: string;
  checked: boolean;
  label: string;
  description?: string;
  describedBy?: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-14 cursor-pointer items-start gap-3 rounded-md border border-line bg-paper px-4 py-3 has-[:checked]:border-sage-600 has-[:checked]:bg-sage-100"
    >
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        defaultChecked={checked}
        aria-describedby={describedBy}
        className="mt-1 size-6 shrink-0 accent-sage-600"
      />
      <span>
        <span className="block font-bold">{label}</span>
        {description ? <span className="block text-muted">{description}</span> : null}
      </span>
    </label>
  );
}

function StepNeed({ services, concerns, state }: StepProps) {
  const err = state.fieldErrors?.need;
  const need = state.values.need;
  const errId = err ? "book-need-error" : undefined;
  return (
    <>
      <UrgentHelp />
      <fieldset id="book-need" tabIndex={-1} className="space-y-6">
        <legend className="text-xl font-bold">What would you like help with?</legend>
        <p className="max-w-prose text-muted">
          Choose a service, or the reason you are asking. If you are not sure, choose “Not sure,
          help me choose” and our team will talk it through with you.
        </p>
        {err ? (
          <p id={errId} className="font-bold text-error">
            Error: {err.join(" ")}
          </p>
        ) : null}

        {services.length ? (
          <div className="space-y-3">
            <h3 className="text-lg">Services</h3>
            {services.map((s) => (
              <RadioCard
                key={s.id}
                id={`need-service-${s.id}`}
                name="need"
                value={`service:${s.id}`}
                checked={need === `service:${s.id}`}
                label={s.name}
                description={s.description}
                describedBy={errId}
              />
            ))}
          </div>
        ) : null}

        {concerns.length ? (
          <div className="space-y-3">
            <h3 className="text-lg">Or the reason you are asking</h3>
            <p id="concern-help" className="max-w-prose text-sm text-muted">
              A reason tells us why you would like an assessment. It is not a promise of treatment:
              the practitioner checks what is suitable when they visit. For long-term body pain, the
              practitioner decides whether a home visit is right for you.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {concerns.map((c) => (
                <RadioCard
                  key={c.id}
                  id={`need-concern-${c.id}`}
                  name="need"
                  value={`concern:${c.id}`}
                  checked={need === `concern:${c.id}`}
                  label={c.label}
                  describedBy={["concern-help", errId].filter(Boolean).join(" ")}
                />
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-3">
          <h3 className="text-lg">Not sure?</h3>
          <RadioCard
            id="need-not-sure"
            name="need"
            value={NOT_SURE}
            checked={need === NOT_SURE}
            label="Not sure, help me choose"
            description="In step 3 you can tell us in a few words what is going on."
            describedBy={errId}
          />
        </div>
      </fieldset>
    </>
  );
}

// ------------------------------------------------------------------ step 2

type PinStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "covered"; locality: string | null }
  | { kind: "notCovered" }
  | { kind: "error" };

function StepWhereWhen({ state, dateMin, dateMax }: StepProps) {
  const v = state.values;
  const err = state.fieldErrors ?? {};
  const [pin, setPin] = useState(v.pinCode ?? "");
  const [pinStatus, setPinStatus] = useState<PinStatus>(
    state.notCovered ? { kind: "notCovered" } : { kind: "idle" },
  );
  const lastChecked = useRef<string | null>(null);

  async function checkPin(value: string) {
    if (!/^[1-9]\d{5}$/.test(value) || lastChecked.current === value) return;
    lastChecked.current = value;
    setPinStatus({ kind: "checking" });
    try {
      const res = await fetch("/api/coverage-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", [CSRF_HEADER]: CSRF_HEADER_VALUE },
        body: JSON.stringify({ pinCode: value }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        covered?: boolean;
        locality?: string | null;
      };
      if (!res.ok || typeof body.covered !== "boolean") {
        setPinStatus({ kind: "error" });
        return;
      }
      if (body.covered) {
        setPinStatus({ kind: "covered", locality: body.locality ?? null });
        const input = document.getElementById("book-locality") as HTMLInputElement | null;
        if (input && !input.value && body.locality) input.value = body.locality;
      } else {
        setPinStatus({ kind: "notCovered" });
      }
    } catch {
      setPinStatus({ kind: "error" });
    }
  }

  const pinError = state.notCovered && pinStatus.kind === "notCovered" ? undefined : err.pinCode;
  return (
    <>
      <Field
        id="book-addressLine"
        label="Full address of the home"
        helper="House or flat number, floor, building, street and area."
        error={err.addressLine}
      >
        <Textarea
          id="book-addressLine"
          name="addressLine"
          rows={3}
          autoComplete="street-address"
          defaultValue={v.addressLine}
          maxLength={ADDRESS_MAX}
          required
          invalid={Boolean(err.addressLine)}
          describedBy={fieldDescribedBy("book-addressLine", true, err.addressLine)}
          className="min-h-24"
        />
      </Field>

      <div className="grid gap-6 sm:grid-cols-2">
        <Field
          id="book-pinCode"
          label="Pin code"
          helper="6 digits. We check it against the areas we visit."
          error={pinError}
        >
          <TextInput
            id="book-pinCode"
            name="pinCode"
            inputMode="numeric"
            autoComplete="postal-code"
            pattern="[1-9][0-9]{5}"
            maxLength={6}
            value={pin}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, "").slice(0, 6);
              setPin(next);
              if (next.length === 6) void checkPin(next);
              else if (pinStatus.kind !== "idle") {
                lastChecked.current = null;
                setPinStatus({ kind: "idle" });
              }
            }}
            onBlur={() => void checkPin(pin)}
            required
            invalid={Boolean(pinError) || pinStatus.kind === "notCovered"}
            describedBy={
              [fieldDescribedBy("book-pinCode", true, pinError), "book-pin-status"]
                .filter(Boolean)
                .join(" ") || undefined
            }
            className="max-w-44 text-lg tracking-[0.12em]"
          />
        </Field>
        <Field
          id="book-locality"
          label="Locality"
          helper="For example the colony, sector or neighbourhood."
          error={err.locality}
        >
          <TextInput
            id="book-locality"
            name="locality"
            autoComplete="address-level3"
            defaultValue={v.locality}
            maxLength={LOCALITY_MAX}
            required
            invalid={Boolean(err.locality)}
            describedBy={fieldDescribedBy("book-locality", true, err.locality)}
          />
        </Field>
      </div>

      <div id="book-pin-status" aria-live="polite">
        {pinStatus.kind === "checking" ? (
          <p className="text-muted">Checking your pin code…</p>
        ) : null}
        {pinStatus.kind === "covered" ? (
          <Notice tone="success" title={`Yes, we visit ${pinStatus.locality ?? "this area"}.`}>
            <p>Please carry on. Our team confirms the exact time with you on the call.</p>
          </Notice>
        ) : null}
        {pinStatus.kind === "notCovered" ? (
          <Notice tone="info" title="We do not cover this area yet">
            <p>
              We are sorry. We only accept requests where we can send a verified practitioner, so we
              cannot take this request. You are welcome to{" "}
              <Link href="/contact" className="font-semibold text-sage-700 underline">
                contact us
              </Link>{" "}
              to ask about your area.
            </p>
          </Notice>
        ) : null}
        {pinStatus.kind === "error" ? (
          <p className="text-muted">
            We could not check the pin code just now. We will check it when you continue.
          </p>
        ) : null}
      </div>

      <Field id="book-landmark" label="Landmark" optional error={err.landmark}>
        <TextInput
          id="book-landmark"
          name="landmark"
          defaultValue={v.landmark}
          maxLength={LANDMARK_MAX}
          invalid={Boolean(err.landmark)}
          describedBy={fieldDescribedBy("book-landmark", false, err.landmark)}
        />
      </Field>

      <Field
        id="book-accessInstructions"
        label="How to reach the door"
        helper="For example: third floor, no lift; gate code; which bell to ring."
        optional
        error={err.accessInstructions}
      >
        <Textarea
          id="book-accessInstructions"
          name="accessInstructions"
          rows={2}
          defaultValue={v.accessInstructions}
          maxLength={ACCESS_INSTRUCTIONS_MAX}
          invalid={Boolean(err.accessInstructions)}
          describedBy={fieldDescribedBy("book-accessInstructions", true, err.accessInstructions)}
          className="min-h-20"
        />
      </Field>

      <Field
        id="book-preferredDate"
        label="Preferred date"
        helper="Any day from today up to 60 days ahead. Our team confirms the actual time with you."
        error={err.preferredDate}
      >
        <TextInput
          id="book-preferredDate"
          name="preferredDate"
          type="date"
          min={dateMin}
          max={dateMax}
          defaultValue={v.preferredDate}
          required
          invalid={Boolean(err.preferredDate)}
          describedBy={fieldDescribedBy("book-preferredDate", true, err.preferredDate)}
          className="max-w-xs"
        />
      </Field>

      <fieldset id="book-preferredTimeSlot" tabIndex={-1} className="space-y-3">
        <legend className="font-bold">Preferred time of day</legend>
        {err.preferredTimeSlot ? (
          <p className="font-bold text-error">Error: {err.preferredTimeSlot.join(" ")}</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-3">
          {(Object.keys(TIME_SLOT_LABELS) as (keyof typeof TIME_SLOT_LABELS)[]).map((slot) => (
            <RadioCard
              key={slot}
              id={`book-slot-${slot}`}
              name="preferredTimeSlot"
              value={slot}
              checked={v.preferredTimeSlot === slot}
              label={TIME_SLOT_LABELS[slot].split(",")[0]!}
              description={TIME_SLOT_LABELS[slot].split(", ")[1]}
            />
          ))}
        </div>
      </fieldset>

      <Checkbox
        id="book-timeFlexible"
        name="timeFlexible"
        defaultChecked={v.timeFlexible === "on"}
        label="I am flexible on time"
        helper="Tick this if another day or time would also suit you."
      />
    </>
  );
}

// ------------------------------------------------------------------ step 3

function CharCount({ id, length, max }: { id: string; length: number; max: number }) {
  return (
    <p id={id} className="text-sm text-muted" aria-live="polite">
      {length} of {max} characters
    </p>
  );
}

function StepAboutYou({ state, charges, signedIn }: StepProps) {
  const v = state.values;
  const err = state.fieldErrors ?? {};
  const uid = useId();
  const [bookingFor, setBookingFor] = useState(v.bookingFor ?? "");
  const [ageBand, setAgeBand] = useState(v.patientAgeBand ?? "");
  const [lengths, setLengths] = useState({
    concernText: v.concernText?.length ?? 0,
    existingCondition: v.existingCondition?.length ?? 0,
    accessibilityNeeds: v.accessibilityNeeds?.length ?? 0,
  });
  const notSure = v.need === NOT_SURE;

  return (
    <>
      {signedIn ? (
        <Notice tone="info" title="You are signed in">
          <p>This request will appear in your account, where you can follow it.</p>
        </Notice>
      ) : null}

      <div className="grid gap-6 sm:grid-cols-2">
        <Field id="book-contactName" label="Your name" error={err.contactName}>
          <TextInput
            id="book-contactName"
            name="contactName"
            autoComplete="name"
            defaultValue={v.contactName}
            maxLength={NAME_MAX}
            required
            invalid={Boolean(err.contactName)}
            describedBy={fieldDescribedBy("book-contactName", false, err.contactName)}
          />
        </Field>
        <Field
          id="book-contactMobile"
          label="Mobile number"
          helper="10 digits. Our team will call you on this number."
          error={err.contactMobile}
        >
          <TextInput
            id="book-contactMobile"
            name="contactMobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            defaultValue={v.contactMobile}
            maxLength={14}
            required
            invalid={Boolean(err.contactMobile)}
            describedBy={fieldDescribedBy("book-contactMobile", true, err.contactMobile)}
            className="max-w-xs"
          />
        </Field>
      </div>

      <fieldset id="book-bookingFor" tabIndex={-1} className="space-y-3">
        <legend className="font-bold">Who is the visit for?</legend>
        {err.bookingFor ? (
          <p className="font-bold text-error">Error: {err.bookingFor.join(" ")}</p>
        ) : null}
        <div
          className="grid gap-3 sm:grid-cols-2"
          onChange={(e) => {
            const t = e.target as HTMLInputElement;
            if (t.name === "bookingFor") setBookingFor(t.value);
          }}
        >
          <RadioCard
            id="book-for-self"
            name="bookingFor"
            value="SELF"
            checked={v.bookingFor === "SELF"}
            label="Myself"
          />
          <RadioCard
            id="book-for-other"
            name="bookingFor"
            value="SOMEONE_ELSE"
            checked={v.bookingFor === "SOMEONE_ELSE"}
            label="Someone else"
            description="For example a parent or a child."
          />
        </div>
      </fieldset>

      {bookingFor === "SOMEONE_ELSE" ? (
        <Field id="book-patientName" label="Their name" error={err.patientName}>
          <TextInput
            id="book-patientName"
            name="patientName"
            defaultValue={v.patientName}
            maxLength={NAME_MAX}
            required
            invalid={Boolean(err.patientName)}
            describedBy={fieldDescribedBy("book-patientName", false, err.patientName)}
          />
        </Field>
      ) : null}

      <fieldset id="book-patientAgeBand" tabIndex={-1} className="space-y-3">
        <legend className="font-bold">Age group of the person the visit is for</legend>
        {err.patientAgeBand ? (
          <p className="font-bold text-error">Error: {err.patientAgeBand.join(" ")}</p>
        ) : null}
        <div
          className="grid gap-3 sm:grid-cols-3"
          onChange={(e) => {
            const t = e.target as HTMLInputElement;
            if (t.name === "patientAgeBand") setAgeBand(t.value);
          }}
        >
          {(Object.keys(AGE_BAND_LABELS) as (keyof typeof AGE_BAND_LABELS)[]).map((band) => (
            <RadioCard
              key={band}
              id={`book-age-${band}`}
              name="patientAgeBand"
              value={band}
              checked={v.patientAgeBand === band}
              label={AGE_BAND_LABELS[band]}
            />
          ))}
        </div>
      </fieldset>

      {ageBand === "UNDER_18" ? (
        <div className="space-y-4">
          <Notice tone="important" title="For someone under 18">
            <p>
              A parent or guardian must make the request and must be present for the whole visit.
            </p>
          </Notice>
          <Checkbox
            id="book-guardianDeclaration"
            name="guardianDeclaration"
            defaultChecked={v.guardianDeclaration === "on"}
            label="I am the parent or guardian of the person the visit is for, and I will be present at the visit."
            error={err.guardianDeclaration}
          />
        </div>
      ) : null}

      <div className="space-y-6 rounded-md border border-line bg-sand px-4 py-5 sm:px-6">
        <div>
          <h3 className="text-xl">A few words about the concern</h3>
          <p className="mt-2 max-w-prose text-muted">
            A short note is enough. Please do not type detailed medical records, test results or
            prescriptions here. The practitioner will ask what they need at the visit.
          </p>
        </div>
        <Field
          id="book-concernText"
          label="Short description"
          helper={
            notSure
              ? "You chose “Not sure”, so please tell us in a few words what you need help with."
              : "For example: knee pain when climbing stairs for three months."
          }
          optional={!notSure}
          error={err.concernText}
        >
          <Textarea
            id="book-concernText"
            name="concernText"
            rows={3}
            defaultValue={v.concernText}
            maxLength={CONCERN_TEXT_MAX}
            onInput={(e) => {
              const n = e.currentTarget.value.length;
              setLengths((l) => ({ ...l, concernText: n }));
            }}
            invalid={Boolean(err.concernText)}
            describedBy={`${fieldDescribedBy("book-concernText", true, err.concernText)} ${uid}-c1`}
            className="min-h-24"
          />
          <CharCount id={`${uid}-c1`} length={lengths.concernText} max={CONCERN_TEXT_MAX} />
        </Field>
        <Field
          id="book-existingCondition"
          label="Relevant existing condition or injury"
          helper="Only if it matters for the visit, for example a recent operation or a fall."
          optional
          error={err.existingCondition}
        >
          <Textarea
            id="book-existingCondition"
            name="existingCondition"
            rows={2}
            defaultValue={v.existingCondition}
            maxLength={CONDITION_TEXT_MAX}
            onInput={(e) => {
              const n = e.currentTarget.value.length;
              setLengths((l) => ({ ...l, existingCondition: n }));
            }}
            invalid={Boolean(err.existingCondition)}
            describedBy={`${fieldDescribedBy("book-existingCondition", true, err.existingCondition)} ${uid}-c2`}
            className="min-h-20"
          />
          <CharCount id={`${uid}-c2`} length={lengths.existingCondition} max={CONDITION_TEXT_MAX} />
        </Field>
        <Field
          id="book-accessibilityNeeds"
          label="Accessibility needs"
          helper="For example: hard of hearing, uses a wheelchair, prefers a family member on the call."
          optional
          error={err.accessibilityNeeds}
        >
          <Textarea
            id="book-accessibilityNeeds"
            name="accessibilityNeeds"
            rows={2}
            defaultValue={v.accessibilityNeeds}
            maxLength={ACCESSIBILITY_TEXT_MAX}
            onInput={(e) => {
              const n = e.currentTarget.value.length;
              setLengths((l) => ({ ...l, accessibilityNeeds: n }));
            }}
            invalid={Boolean(err.accessibilityNeeds)}
            describedBy={`${fieldDescribedBy("book-accessibilityNeeds", true, err.accessibilityNeeds)} ${uid}-c3`}
            className="min-h-20"
          />
          <CharCount
            id={`${uid}-c3`}
            length={lengths.accessibilityNeeds}
            max={ACCESSIBILITY_TEXT_MAX}
          />
        </Field>
      </div>

      <section
        aria-labelledby="book-fees"
        className="space-y-3 rounded-md border border-line bg-paper px-4 py-5 sm:px-6"
      >
        <h3 id="book-fees" className="text-xl">
          Fees and charges
        </h3>
        <ul className="list-disc space-y-2 pl-6 marker:text-clay-600">
          <li>
            Our representative tells you the fee on the call, before anything is booked. Travel is
            included in the fee.
          </li>
          <li>
            You pay the practitioner after the visit, in cash or by UPI. There is no online payment.
          </li>
          <li>
            Cancelling costs {charges.cancel} and changing the time costs {charges.reschedule}, but
            only if you ask after your visit is marked “{charges.fromStatus}”. Before then there is
            no charge, and there is never a charge when SOMATRIX cancels or changes the time.
          </li>
          <li>
            You can ask to cancel or change the time from the Track page; our team then makes the
            change.
          </li>
        </ul>
        <p className="text-sm text-muted">
          NEEDS CONFIRMATION: these charge rules are awaiting final confirmation by the SOMATRIX
          founders.{" "}
          <Link href="/cancellation-policy" className="font-semibold text-sage-700 underline">
            Read the full cancellation policy
          </Link>
          .
        </p>
      </section>

      <fieldset className="space-y-5">
        <legend className="text-xl font-bold">Before you send</legend>
        <Checkbox
          id="book-contactConsent"
          name="contactConsent"
          defaultChecked={v.contactConsent === "on"}
          label="I agree that the SOMATRIX team may contact me by phone about this request."
          error={err.contactConsent}
        />
        <Checkbox
          id="book-emergencyAcknowledged"
          name="emergencyAcknowledged"
          defaultChecked={v.emergencyAcknowledged === "on"}
          label="I understand SOMATRIX is not an emergency service; for urgent help I will call 112."
          error={err.emergencyAcknowledged}
        />
        <Checkbox
          id="book-practitionerShareConsent"
          name="practitionerShareConsent"
          defaultChecked={v.practitionerShareConsent === "on"}
          label="I agree that my booking details may be shared with the practitioner assigned to my visit. (Optional)"
          helper="If you leave this unticked, our representative will ask you on the call. The practitioner needs your address and the details of the concern to visit."
        />
        <p className="max-w-prose">
          How we use and protect your details is explained in our{" "}
          <Link href="/privacy" className="font-semibold text-sage-700 underline">
            Privacy Notice
          </Link>
          . Sending this form tells us you have seen it and the charges above.
        </p>
      </fieldset>
    </>
  );
}
