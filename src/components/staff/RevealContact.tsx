"use client";

/**
 * Shows the address or the mobile number only when a staff member asks. Each
 * press is a POST that writes its own audit entry; nothing is put in the URL.
 * The mobile number is a tap-to-call link.
 */
import { useActionState } from "react";

import { revealContactAction, type RevealState } from "@/app/ops/actions";

const IDLE: RevealState = { status: "idle" };

function telHref(e164: string): string {
  return `tel:${e164.replace(/[^+\d]/g, "")}`;
}

function formatMobile(e164: string): string {
  const d = e164.replace(/^\+91/, "");
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

export function RevealContact({
  bookingId,
  field,
}: {
  bookingId: string;
  field: "address" | "mobile";
}) {
  const [state, action, pending] = useActionState(revealContactAction, IDLE);
  const label = field === "address" ? "Show address" : "Show mobile number";
  const c = state.contact;
  return (
    <div className="mt-3">
      {c?.field === "mobile" ? (
        <p className="text-lg">
          <a className="font-semibold text-sage-700 underline" href={telHref(c.mobileE164)}>
            Call {formatMobile(c.mobileE164)}
          </a>
        </p>
      ) : null}
      {c?.field === "address" ? (
        <div className="rounded-md border border-line bg-paper p-4">
          <p className="whitespace-pre-line">{c.addressLine}</p>
          {c.landmark ? <p className="mt-1">Landmark: {c.landmark}</p> : null}
          <p className="mt-1">
            {c.locality}, {c.pinCode}
          </p>
          {c.accessInstructions ? (
            <p className="mt-2">Access instructions: {c.accessInstructions}</p>
          ) : null}
        </div>
      ) : null}
      {state.status === "error" ? (
        <p role="alert" className="mt-2 text-error">
          <strong>Problem: </strong>
          {state.message}
          {state.requestId ? ` Reference: ${state.requestId}` : ""}
        </p>
      ) : null}
      {!c ? (
        <form action={action}>
          <input type="hidden" name="bookingId" value={bookingId} readOnly />
          <input type="hidden" name="field" value={field} readOnly />
          <button
            type="submit"
            disabled={pending}
            className="min-h-11 rounded-md border border-clay-600 bg-paper px-4 py-2 font-semibold text-clay-700 hover:bg-clay-100"
          >
            {pending ? "Please wait…" : label}
          </button>
          <p className="mt-1 text-sm text-muted">Opening this is recorded in the audit log.</p>
        </form>
      ) : null}
    </div>
  );
}
