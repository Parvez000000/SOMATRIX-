"use client";

/**
 * A staff action form. Plain-language errors with a request id, and an
 * optional confirmation dialog (native <dialog>) for destructive steps such
 * as cancelling, reassigning, rejecting, waiving or deactivating.
 */
import { type ReactNode, useActionState, useId, useRef } from "react";

import { FormStateContext } from "@/components/forms/Form";
import { type FormState, IDLE } from "@/server/auth/formState";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

const BUTTON =
  "min-h-11 rounded-md px-5 py-2 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sage-700 disabled:opacity-70";
const PRIMARY = `${BUTTON} bg-sage-600 text-white hover:bg-sage-700`;
const SECONDARY = `${BUTTON} border border-clay-600 bg-paper text-clay-700 hover:bg-clay-100`;

export function ActionForm({
  action,
  submitLabel,
  children,
  confirm,
  secondary = false,
  hidden = {},
}: {
  action: Action;
  submitLabel: string;
  children?: ReactNode;
  /** When set, the button asks for confirmation in a dialog first. */
  confirm?: string;
  secondary?: boolean;
  hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  const formId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cls = secondary ? SECONDARY : PRIMARY;
  return (
    <form id={formId} action={formAction} noValidate className="mt-4 flex max-w-xl flex-col gap-4">
      <FormStateContext.Provider value={state}>
        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-md border border-error bg-error-bg px-4 py-3 text-error"
          >
            <p>
              <strong>Problem: </strong>
              {state.message}
            </p>
            {state.requestId ? <p className="mt-1 text-sm">Reference: {state.requestId}</p> : null}
          </div>
        ) : null}
        {state.status === "ok" && state.message ? (
          <p role="status" className="rounded-md bg-success-bg px-4 py-3 text-success">
            {state.message}
          </p>
        ) : null}
        {Object.entries(hidden).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} readOnly />
        ))}
        {children}
        <div>
          {confirm ? (
            <>
              <button
                type="button"
                className={cls}
                disabled={pending}
                onClick={() => dialogRef.current?.showModal()}
              >
                {pending ? "Please wait…" : submitLabel}
              </button>
              <dialog
                ref={dialogRef}
                aria-labelledby={`${formId}-title`}
                className="m-auto max-w-md rounded-lg border border-line bg-paper p-6 text-ink"
              >
                <h2 id={`${formId}-title`} className="text-xl font-semibold">
                  Are you sure?
                </h2>
                <p className="mt-3">{confirm}</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <button
                    type="submit"
                    form={formId}
                    className={SECONDARY}
                    onClick={() => dialogRef.current?.close()}
                  >
                    Yes, {submitLabel.toLowerCase()}
                  </button>
                  <button
                    type="button"
                    className={PRIMARY}
                    onClick={() => dialogRef.current?.close()}
                  >
                    No, go back
                  </button>
                </div>
              </dialog>
            </>
          ) : (
            <button type="submit" disabled={pending} className={cls}>
              {pending ? "Please wait…" : submitLabel}
            </button>
          )}
        </div>
      </FormStateContext.Provider>
    </form>
  );
}
