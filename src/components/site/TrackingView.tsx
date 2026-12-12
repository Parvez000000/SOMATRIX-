import Link from "next/link";
import { safeHref } from "@/lib/security/safeUrl";
import type { ReactNode } from "react";

import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { STATUS_LABELS, STATUS_PATH, TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import { formatRupees } from "@/lib/utils/money";
import { formatDateLong, formatIst, formatIstTime, istDateString } from "@/lib/utils/time";
import type { TrackingBookingDTO } from "@/server/dto/booking";

/**
 * A customer's view of one request (guests at /track, signed-in customers in
 * their account). It shows only what the tracking DTO carries: never the
 * address, contact details or any health-related text.
 */
export interface AfterVisitLinks {
  receiptHref: string;
  receiptPdfHref: string;
  followUpHref: string;
  /** The feedback form, bound to the right server action by the page. */
  feedbackForm: ReactNode;
}

export function TrackingView({
  booking: b,
  changeForms,
  afterVisit,
}: {
  booking: TrackingBookingDTO;
  /** The cancel / reschedule forms, bound to the right server action by the page. */
  changeForms?: ReactNode;
  /** Part 9: receipt, feedback and follow-up for a completed visit. */
  afterVisit?: AfterVisitLinks;
}) {
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-line pb-6">
        <div>
          <p className="text-muted">Reference</p>
          <p className="font-serif text-2xl font-semibold tracking-wide whitespace-nowrap">
            {b.reference}
          </p>
        </div>
        <div>
          <p className="text-muted">Status now</p>
          <p className="text-xl font-bold text-sage-700">{STATUS_LABELS[b.status]}</p>
        </div>
      </div>

      <StatusMessage booking={b} />

      <section aria-labelledby="track-timeline" className="space-y-4">
        <h2 id="track-timeline" className="text-2xl">
          Progress
        </h2>
        <Timeline booking={b} />
      </section>

      <section aria-labelledby="track-request" className="space-y-4">
        <h2 id="track-request" className="text-2xl">
          Your request
        </h2>
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-[12rem_1fr]">
          <dt className="font-bold">Service</dt>
          <dd>{b.serviceName ?? "Not chosen yet. Our representative will help you choose."}</dd>
          <dt className="font-bold">Preferred date</dt>
          <dd>{formatDateLong(b.preferredDate)}</dd>
          <dt className="font-bold">Preferred time</dt>
          <dd>
            {TIME_SLOT_LABELS[b.preferredTimeSlot]}
            {b.timeFlexible ? " (flexible on time)" : ""}
          </dd>
          <dt className="font-bold">Sent on</dt>
          <dd>{formatIst(b.createdAt)}</dd>
        </dl>
      </section>

      {b.practitioner ? (
        <section aria-labelledby="track-practitioner" className="space-y-4">
          <h2 id="track-practitioner" className="text-2xl">
            Your practitioner
          </h2>
          <div className="rounded-md border border-line bg-paper px-5 py-4">
            <p className="text-lg font-bold">{b.practitioner.displayName}</p>
            {b.practitioner.credentials.length ? (
              <>
                <p className="mt-2 text-muted">Verified by SOMATRIX:</p>
                <ul className="mt-1 list-disc space-y-1 pl-6 marker:text-clay-600">
                  {b.practitioner.credentials.map((c, i) => (
                    <li key={i}>
                      {c.title}, {c.issuer}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {b.visit ? (
        <section aria-labelledby="track-visit" className="space-y-4">
          <h2 id="track-visit" className="text-2xl">
            Visit details
          </h2>
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-[12rem_1fr]">
            <dt className="font-bold">Arrival window</dt>
            <dd>{arrivalWindow(b.visit.arrivalWindowStart, b.visit.arrivalWindowEnd)}</dd>
            <dt className="font-bold">Fee</dt>
            <dd>
              {b.visit.quotedFeePaise !== null
                ? `${formatRupees(b.visit.quotedFeePaise)} (travel included)`
                : "Our representative will tell you"}
            </dd>
            <dt className="font-bold">Payment</dt>
            <dd>
              Pay the practitioner after the visit, in cash or by UPI. There is no online payment.
            </dd>
          </dl>
        </section>
      ) : null}

      {b.pendingCharges.length ? (
        <Notice tone="warning" title="Charge to pay">
          <ul className="list-disc space-y-2 pl-6">
            {b.pendingCharges.map((c, i) => (
              <li key={i}>
                <strong>
                  {c.type === "CANCELLATION" ? "Cancellation charge" : "Rescheduling charge"}:{" "}
                  {formatRupees(c.amountPaise)}
                </strong>
                <span className="block">{chargeReason(c)}</span>
              </li>
            ))}
          </ul>
          <p>
            Our team will tell you how to pay it. If you think it is wrong, please contact us. NEEDS
            CONFIRMATION: charge rules awaiting the founders&rsquo; confirmation.
          </p>
        </Notice>
      ) : null}

      {b.afterVisit && afterVisit ? <AfterVisit booking={b} links={afterVisit} /> : null}

      {b.openChangeRequests.length ? (
        <Notice tone="info" title="What you have asked for" role="status">
          <ul className="list-disc pl-6">
            {b.openChangeRequests.map((c, i) => (
              <li key={i}>
                {c.type === "CANCEL"
                  ? "You asked to cancel this request"
                  : `You asked to change the time to ${c.newDate ? formatDateLong(c.newDate) : "another day"}${c.newTimeSlot ? `, ${TIME_SLOT_LABELS[c.newTimeSlot].toLowerCase()}` : ""}`}{" "}
                (on {formatIst(c.createdAt)}). Our team will contact you to arrange it.
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}

      {b.canRequestChange ? changeForms : null}
    </div>
  );
}

function chargeReason(c: TrackingBookingDTO["pendingCharges"][number]): string {
  const what = c.type === "CANCELLATION" ? "to cancel" : "to change the time";
  const when = formatIst(c.requestedAt ?? c.createdAt);
  const status = c.statusAtRequest ? STATUS_LABELS[c.statusAtRequest] : null;
  return status
    ? `You asked ${what} on ${when}, when the visit was already ${status.toLowerCase()}. Under our charge rules this has a fixed charge.`
    : `You asked ${what} on ${when}, after the visit was confirmed. Under our charge rules this has a fixed charge.`;
}

function AfterVisit({
  booking: b,
  links,
}: {
  booking: TrackingBookingDTO;
  links: AfterVisitLinks;
}) {
  const v = b.afterVisit!;
  return (
    <section aria-labelledby="track-after" className="space-y-8 border-t border-line pt-8">
      <h2 id="track-after" className="text-2xl">
        After your visit
      </h2>
      {v.receiptAvailable ? (
        <div className="space-y-2">
          <h3 className="text-xl">Receipt</h3>
          <p className="max-w-prose text-muted">
            A receipt for the amount you paid the practitioner.
          </p>
          <p className="flex flex-wrap gap-x-6 gap-y-2">
            <Link
              href={safeHref(links.receiptHref)}
              className="font-semibold text-sage-700 underline"
            >
              View and print your receipt
            </Link>
            <a
              href={safeHref(links.receiptPdfHref)}
              className="font-semibold text-sage-700 underline"
              download
            >
              Download it as a PDF
            </a>
          </p>
        </div>
      ) : null}
      <div className="space-y-3">
        <h3 className="text-xl">Your feedback</h3>
        {v.feedbackGiven ? (
          <p>Thank you, we have your feedback for this visit.</p>
        ) : (
          <>
            <p className="max-w-prose text-muted">
              Tell us how the visit went. Only the SOMATRIX team sees it; it is never published.
            </p>
            {links.feedbackForm}
          </>
        )}
      </div>
      {v.canFollowUp ? (
        <div className="space-y-3">
          <h3 className="text-xl">Need another visit?</h3>
          <p className="max-w-prose text-muted">
            Start a follow-up request with the details of this visit filled in. You can change
            anything before you send it, and our team will call you as before.
          </p>
          <ButtonLink href={safeHref(links.followUpHref)}>Request a follow-up visit</ButtonLink>
        </div>
      ) : null}
    </section>
  );
}

function arrivalWindow(start: Date | null, end: Date | null): string {
  if (!start || !end) return "Our representative will tell you";
  return `${formatDateLong(istDateString(start))}, between ${formatIstTime(start)} and ${formatIstTime(end)}`;
}

function StatusMessage({ booking: b }: { booking: TrackingBookingDTO }) {
  switch (b.status) {
    case "REQUEST_RECEIVED":
    case "AWAITING_CUSTOMER_CALL":
      return (
        <Notice tone="info" title="Request received">
          <p>A SOMATRIX representative will contact you. This is not a confirmed visit yet.</p>
        </Notice>
      );
    case "AVAILABILITY_CHECKED":
    case "RESCHEDULED":
      return (
        <Notice tone="info" title="We are arranging your visit">
          <p>
            Our representative is finding a suitable verified practitioner for the time you agreed.
            This is not a confirmed visit yet.
          </p>
        </Notice>
      );
    case "PRACTITIONER_ASSIGNED":
      return (
        <Notice tone="info" title="A practitioner has been proposed">
          <p>
            Your SOMATRIX representative will confirm the practitioner and the fee with you. The
            visit is booked only after you agree.
          </p>
        </Notice>
      );
    case "CONFIRMED":
      return (
        <Notice tone="success" title="Your visit is confirmed">
          <p>The practitioner will arrive within the window below. You pay them after the visit.</p>
        </Notice>
      );
    case "VISIT_IN_PROGRESS":
      return (
        <Notice tone="info" title="Visit in progress">
          <p>The practitioner is with you now.</p>
        </Notice>
      );
    case "COMPLETED":
      return (
        <Notice tone="success" title="Visit completed">
          <p>Thank you for choosing SOMATRIX.</p>
        </Notice>
      );
    case "CANCELLED":
      return (
        <Notice tone="info" title="This request is cancelled">
          <p>If you still need a visit, you are welcome to send a new request.</p>
        </Notice>
      );
  }
}

/** The normal path with what has happened so far. Exact status labels only. */
function Timeline({ booking: b }: { booking: TrackingBookingDTO }) {
  const reached = new Map<string, Date>();
  for (const e of b.timeline) reached.set(e.status, e.at);
  const currentIndex = STATUS_PATH.indexOf(b.status);
  const extra = b.timeline.filter((e) => !STATUS_PATH.includes(e.status));
  return (
    <ol className="space-y-0">
      {STATUS_PATH.map((status, i) => {
        const at = reached.get(status);
        const isCurrent = status === b.status;
        const done = isCurrent || at !== undefined || (currentIndex >= 0 && i < currentIndex);
        return (
          <li
            key={status}
            aria-current={isCurrent ? "step" : undefined}
            className="relative flex gap-4 pb-5 last:pb-0"
          >
            <span
              aria-hidden="true"
              className={
                "mt-1.5 size-4 shrink-0 rounded-full border-2 " +
                (isCurrent
                  ? "border-sage-700 bg-sage-600"
                  : done
                    ? "border-sage-600 bg-sage-100"
                    : "border-field-border bg-paper")
              }
            />
            <span>
              <span className={isCurrent ? "font-bold" : done ? "" : "text-muted"}>
                {STATUS_LABELS[status]}
              </span>
              <span className="sr-only">
                {isCurrent ? " (current)" : done ? " (done)" : " (not yet)"}
              </span>
              {at ? <span className="block text-sm text-muted">{formatIst(at)}</span> : null}
            </span>
          </li>
        );
      })}
      {extra.map((e, i) => (
        <li key={`extra-${i}`} className="relative flex gap-4 pt-5">
          <span
            aria-hidden="true"
            className="mt-1.5 size-4 shrink-0 rounded-full border-2 border-clay-600 bg-clay-100"
          />
          <span>
            <span className={e.status === b.status ? "font-bold" : ""}>
              {STATUS_LABELS[e.status]}
            </span>
            <span className="block text-sm text-muted">{formatIst(e.at)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
