"use client";

/**
 * The page Google sends the person back to. Loading it (a GET) changes
 * nothing: this form posts the one-time code to googleFinishAction, which
 * does the checks and signs in. With JavaScript it posts itself straight
 * away; without, the person presses the button.
 */
import { useActionState, useEffect, useRef } from "react";

import { googleFinishAction } from "@/app/_actions/auth";
import { IDLE } from "@/server/auth/formState";

export function GoogleFinish({ code, state }: { code: string; state: string }) {
  const [result, formAction, pending] = useActionState(googleFinishAction, IDLE);
  const formRef = useRef<HTMLFormElement>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    formRef.current?.requestSubmit();
  }, []);
  return (
    <form ref={formRef} action={formAction} className="mt-6 flex max-w-md flex-col gap-4">
      {result.status === "error" && result.message ? (
        <div
          role="alert"
          className="rounded-lg border border-[#9B2C2C] bg-[#FBE9E7] px-4 py-3 text-[#9B2C2C]"
        >
          <p>
            <strong>Problem: </strong>
            {result.message}
          </p>
          {result.requestId ? <p className="mt-1 text-sm">Reference: {result.requestId}</p> : null}
        </div>
      ) : (
        <p role="status">Signing you in with Google…</p>
      )}
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="state" value={state} />
      <div>
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-lg bg-[#4D6B58] px-5 py-2 font-semibold text-white hover:bg-[#3E5849] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#3E5849] disabled:opacity-70"
        >
          {pending ? "Please wait…" : "Continue"}
        </button>
      </div>
    </form>
  );
}
