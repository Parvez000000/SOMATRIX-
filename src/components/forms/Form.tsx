"use client";

/**
 * A server-action form with accessible, plain-language errors. Labels sit
 * above fields, errors are announced and never rely on colour alone. The
 * visual design system arrives in Part 4; these are deliberately plain.
 */
import Link from "next/link";
import { createContext, type ReactNode, useActionState, useContext, useId } from "react";

import { PasswordInput } from "@/components/ui/PasswordInput";
import { type FormState, IDLE } from "@/server/auth/formState";

import { BotCheck } from "./BotCheck";

export const FormStateContext = createContext<FormState>(IDLE);
const StateContext = FormStateContext;

export type FormAction = (prev: FormState, form: FormData) => Promise<FormState>;

export function Form(props: {
  action: FormAction;
  submitLabel: string;
  children?: ReactNode;
  /** Shown instead of the form after a successful submit. */
  success?: ReactNode;
  secondary?: boolean;
}) {
  const [state, formAction, pending] = useActionState(props.action, IDLE);
  return <FormView {...props} state={state} formAction={formAction} pending={pending} />;
}

/** The form itself, for callers that hold the action state (see EnrolmentPanel). */
export function FormView({
  state,
  formAction,
  pending,
  submitLabel,
  children,
  success,
  secondary = false,
}: {
  state: FormState;
  formAction: (form: FormData) => void;
  pending: boolean;
  submitLabel: string;
  children?: ReactNode;
  success?: ReactNode;
  secondary?: boolean;
}) {
  if (state.recoveryCodes) return <RecoveryCodes codes={state.recoveryCodes} />;
  if (state.status === "ok" && success) return <div role="status">{success}</div>;
  return (
    <form action={formAction} noValidate className="mt-6 flex max-w-md flex-col gap-5">
      <StateContext.Provider value={state}>
        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-[#9B2C2C] bg-[#FBE9E7] px-4 py-3 text-[#9B2C2C]"
          >
            <p>
              <strong>Problem: </strong>
              {state.message}
            </p>
            {state.requestId ? <p className="mt-1 text-sm">Reference: {state.requestId}</p> : null}
          </div>
        ) : null}
        {state.status === "ok" && state.message ? (
          <p role="status" className="rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
            {state.message}
          </p>
        ) : null}
        {children}
        <div>
          <button
            type="submit"
            disabled={pending}
            className={
              "min-h-11 rounded-lg px-5 py-2 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#3E5849] disabled:opacity-70 " +
              (secondary
                ? "border border-[#A85A3C] bg-[#FFFDF9] text-[#8F4A30]"
                : "bg-[#4D6B58] text-white hover:bg-[#3E5849]")
            }
          >
            {pending ? "Please wait…" : submitLabel}
          </button>
        </div>
      </StateContext.Provider>
    </form>
  );
}

const FIELD_INPUT_CLASS =
  "min-h-11 rounded-lg border border-[#76806F] bg-[#FFFDF9] px-3 py-2 text-[#2E3732] focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-[#3E5849]";

export function Field({
  name,
  label,
  type = "text",
  autoComplete,
  inputMode,
  helper,
  defaultValue,
  required = true,
}: {
  name: string;
  label: string;
  type?: "text" | "email" | "password" | "tel" | "date" | "time" | "datetime-local";
  autoComplete?: string;
  inputMode?: "numeric" | "email" | "tel" | "text";
  helper?: string;
  defaultValue?: string;
  required?: boolean;
}) {
  const state = useContext(StateContext);
  const id = useId();
  const errors = state.fieldErrors?.[name];
  // Secrets are never echoed back; other fields keep what was typed after an error.
  const echoed = type === "password" ? undefined : state.values?.[name];
  const helperId = helper ? `${id}-help` : undefined;
  const errorId = errors?.length ? `${id}-error` : undefined;
  const describedBy = [helperId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
        {required ? null : <span className="font-normal text-[#596459]"> (optional)</span>}
      </label>
      {helper ? (
        <p id={helperId} className="text-sm text-[#596459]">
          {helper}
        </p>
      ) : null}
      {type === "password" ? (
        <PasswordInput
          id={id}
          name={name}
          autoComplete={autoComplete}
          required={required}
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={describedBy}
          className={FIELD_INPUT_CLASS}
        />
      ) : (
        <input
          id={id}
          name={name}
          type={type}
          autoComplete={autoComplete}
          inputMode={inputMode}
          defaultValue={echoed ?? defaultValue}
          required={required}
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={describedBy}
          className={FIELD_INPUT_CLASS}
        />
      )}
      {errors?.length ? (
        <p id={errorId} className="text-[#9B2C2C]">
          <strong>Error: </strong>
          {errors.join(" ")}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: ReactNode;
  defaultChecked?: boolean;
}) {
  const state = useContext(StateContext);
  const id = useId();
  const errors = state.fieldErrors?.[name];
  const errorId = errors?.length ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-3">
        <input
          id={id}
          name={name}
          type="checkbox"
          value="yes"
          defaultChecked={state.values ? state.values[name] === "yes" : defaultChecked}
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={errorId}
          className="mt-1 size-6 accent-[#4D6B58] focus-visible:outline-3 focus-visible:outline-[#3E5849]"
        />
        <label htmlFor={id}>{label}</label>
      </div>
      {errors?.length ? (
        <p id={errorId} className="text-[#9B2C2C]">
          <strong>Error: </strong>
          {errors.join(" ")}
        </p>
      ) : null}
    </div>
  );
}

const INPUT_CLASS =
  "rounded-lg border border-[#76806F] bg-[#FFFDF9] px-3 py-2 text-[#2E3732] focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-[#3E5849]";

function FieldErrors({ id, errors }: { id?: string; errors?: string[] }) {
  if (!errors?.length) return null;
  return (
    <p id={id} className="text-[#9B2C2C]">
      <strong>Error: </strong>
      {errors.join(" ")}
    </p>
  );
}

/** Plain-text area. The value is shown back as text, never as HTML. */
export function TextArea({
  name,
  label,
  helper,
  defaultValue,
  maxLength,
  required = true,
}: {
  name: string;
  label: string;
  helper?: string;
  defaultValue?: string;
  maxLength?: number;
  required?: boolean;
}) {
  const state = useContext(StateContext);
  const id = useId();
  const errors = state.fieldErrors?.[name];
  const helperId = helper ? `${id}-help` : undefined;
  const errorId = errors?.length ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
        {required ? null : <span className="font-normal text-[#596459]"> (optional)</span>}
      </label>
      {helper ? (
        <p id={helperId} className="text-sm text-[#596459]">
          {helper}
        </p>
      ) : null}
      <textarea
        id={id}
        name={name}
        rows={5}
        maxLength={maxLength}
        defaultValue={state.values?.[name] ?? defaultValue}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={[helperId, errorId].filter(Boolean).join(" ") || undefined}
        className={INPUT_CLASS}
      />
      <FieldErrors id={errorId} errors={errors} />
    </div>
  );
}

/** A file picker. The server checks the real file type by its content. */
export function FileField({
  name,
  label,
  helper,
  accept,
}: {
  name: string;
  label: string;
  helper?: string;
  accept: string;
}) {
  const state = useContext(StateContext);
  const id = useId();
  const errors = state.fieldErrors?.[name];
  const helperId = helper ? `${id}-help` : undefined;
  const errorId = errors?.length ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {helper ? (
        <p id={helperId} className="text-sm text-[#596459]">
          {helper}
        </p>
      ) : null}
      <input
        id={id}
        name={name}
        type="file"
        accept={accept}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={[helperId, errorId].filter(Boolean).join(" ") || undefined}
        className={`min-h-11 ${INPUT_CLASS}`}
      />
      <FieldErrors id={errorId} errors={errors} />
    </div>
  );
}

export function Hidden({ name, value }: { name: string; value: string }) {
  return <input type="hidden" name={name} value={value} readOnly />;
}

export function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <section
      role="status"
      aria-labelledby="recovery-heading"
      className="mt-6 max-w-md rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-5"
    >
      <h2 id="recovery-heading" className="text-xl font-semibold">
        Your recovery codes
      </h2>
      <p className="mt-2">
        Save these somewhere safe, such as a password manager or a printed sheet. Each code works
        once if you lose your phone. They will not be shown again.
      </p>
      <ul className="mt-4 grid grid-cols-2 gap-2 font-mono text-lg">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <p className="mt-4">
        <Link className="text-[#3E5849] underline" href="/login/continue">
          I have saved my codes, continue
        </Link>
      </p>
    </section>
  );
}

/**
 * The Turnstile check inside a server-action form (Part 11). It resets after
 * every submit. With `onlyWhenAsked`, it appears only once the server has
 * said the next attempt needs it (sign-in after repeated failures).
 */
export function FormBotCheck({
  action,
  onlyWhenAsked = false,
}: {
  action: "contact" | "signup" | "login";
  onlyWhenAsked?: boolean;
}) {
  const state = useContext(StateContext);
  if (onlyWhenAsked && !state.botCheck) return null;
  return <BotCheck action={action} resetSignal={state} />;
}
