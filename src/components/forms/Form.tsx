"use client";

/**
 * A server-action form with accessible, plain-language errors. Labels sit
 * above fields, errors are announced and never rely on colour alone. The
 * visual design system arrives in Part 4; these are deliberately plain.
 */
import Link from "next/link";
import { createContext, type ReactNode, useActionState, useContext, useId } from "react";

import { type FormState, IDLE } from "@/server/auth/formState";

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
  type?: "text" | "email" | "password" | "tel";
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
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        inputMode={inputMode}
        defaultValue={echoed ?? defaultValue}
        required={required}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={[helperId, errorId].filter(Boolean).join(" ") || undefined}
        className="min-h-11 rounded-lg border border-[#76806F] bg-[#FFFDF9] px-3 py-2 text-[#2E3732] focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-[#3E5849]"
      />
      {errors?.length ? (
        <p id={errorId} className="text-[#9B2C2C]">
          <strong>Error: </strong>
          {errors.join(" ")}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({ name, label }: { name: string; label: ReactNode }) {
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
          defaultChecked={state.values?.[name] === "yes"}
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
