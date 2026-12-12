"use client";

/**
 * ADMIN only: shows a visit's notes when asked. Each press is a POST that is
 * written to the audit log. Rendered only when VISIT_NOTES_ENABLED is on.
 */
import { useActionState } from "react";

import { revealVisitNotesAction, type VisitNotesState } from "@/app/ops/actions";

const IDLE: VisitNotesState = { status: "idle" };

const istFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});

export function RevealVisitNotes({ bookingId }: { bookingId: string }) {
  const [state, action, pending] = useActionState(revealVisitNotesAction, IDLE);
  return (
    <div className="mt-3">
      {state.notes ? (
        state.notes.length === 0 ? (
          <p>No visit notes.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {state.notes.map((n) => (
              <li key={n.id} className="rounded-md border border-line bg-paper p-4">
                <p className="text-sm text-muted">
                  {istFormat.format(new Date(n.createdAt))}
                  {n.authorName ? ` · ${n.authorName}` : ""}
                </p>
                <p className="mt-1 whitespace-pre-line">{n.content}</p>
              </li>
            ))}
          </ul>
        )
      ) : null}
      {state.status === "error" ? (
        <p role="alert" className="mt-2 text-error">
          <strong>Problem: </strong>
          {state.message}
          {state.requestId ? ` Reference: ${state.requestId}` : ""}
        </p>
      ) : null}
      {!state.notes ? (
        <form action={action}>
          <input type="hidden" name="bookingId" value={bookingId} readOnly />
          <button
            type="submit"
            disabled={pending}
            className="min-h-11 rounded-md border border-clay-600 bg-paper px-4 py-2 font-semibold text-clay-700 hover:bg-clay-100"
          >
            {pending ? "Please wait…" : "Show visit notes"}
          </button>
          <p className="mt-1 text-sm text-muted">Opening this is recorded in the audit log.</p>
        </form>
      ) : null}
    </div>
  );
}
