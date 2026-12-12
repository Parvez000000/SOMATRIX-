import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";

import { Checkbox, Field, TextArea } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading } from "@/components/PageShell";
import { PractitionerFrame } from "@/components/practitioner/PractitionerFrame";
import { ActionForm } from "@/components/staff/ActionForm";
import { AGE_BAND_LABELS, STATUS_LABELS } from "@/lib/bookingStatus";
import { formatRupees } from "@/lib/utils/money";
import { formatDateLong, formatIst, formatIstTime, istDateString } from "@/lib/utils/time";
import { requireRoleOrLogin } from "@/server/auth/session";
import {
  ISSUE_KIND_LABELS,
  ISSUE_NOTE_MAX,
  NO_PAYMENT_REASON_MAX,
  OUTCOME_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_NOTE_MAX,
  REASON_MAX,
  SUITABILITY_STATEMENT,
  VISIT_NOTE_MAX,
} from "@/server/bookings/visitFlow";
import { ForbiddenError } from "@/server/errors";
import { getVisitForPractitioner, type PractitionerVisitDTO } from "@/server/repositories/visits";

import {
  addVisitNoteAction,
  completeVisitAction,
  raiseIssueAction,
  startVisitAction,
} from "../../actions";

export const metadata: Metadata = { title: "Visit", robots: { index: false } };

export default function VisitPage({ params }: PageProps<"/practitioner/visits/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Visit params={params} />
    </Suspense>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-line py-2 sm:grid-cols-[12rem_1fr]">
      <dt className="font-semibold">{label}</dt>
      <dd>{children ?? <span className="text-muted">Not given</span>}</dd>
    </div>
  );
}

function telHref(e164: string): string {
  return `tel:${e164.replace(/[^+\d]/g, "")}`;
}

function formatMobile(e164: string): string {
  const d = e164.replace(/^\+91/, "");
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

/** Now in India time as YYYY-MM-DDTHH:MM, the default for the payment time. */
function istNowLocal(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

async function Visit({ params }: { params: PageProps<"/practitioner/visits/[id]">["params"] }) {
  const { session, actor } = await requireRoleOrLogin(["PRACTITIONER"]);
  const { id } = await params;
  await connection();
  let v: PractitionerVisitDTO | null = null;
  try {
    v = await getVisitForPractitioner(actor, id);
  } catch (err) {
    if (!(err instanceof ForbiddenError)) throw err;
  }
  // Not assigned to this practitioner, no consent, or not found: the same 404.
  if (!v) notFound();
  const d = v.visitDetails;
  const now = new Date();

  return (
    <PractitionerFrame name={session.name} title={v.serviceName ?? "Visit"}>
      <p className="mt-2">
        <Link className="text-sage-700 underline" href="/practitioner">
          Back to my visits
        </Link>
      </p>
      <dl className="mt-6">
        <Row label="Status">
          <strong>{STATUS_LABELS[v.status]}</strong>
        </Row>
        <Row label="Arrival window">
          {v.arrivalWindowStart && v.arrivalWindowEnd
            ? `${formatDateLong(istDateString(v.arrivalWindowStart))}, ${formatIstTime(v.arrivalWindowStart)} to ${formatIstTime(v.arrivalWindowEnd)}`
            : `${formatDateLong(v.preferredDate)} (window not set yet)`}
        </Row>
        <Row label="Reference">{v.reference}</Row>
        {v.quotedFeePaise !== null ? (
          <Row label="Fee to collect">
            {formatRupees(v.quotedFeePaise)} after the visit (travel included)
          </Row>
        ) : null}
      </dl>

      <section aria-labelledby="customer" className="mt-10">
        <h2 id="customer" className="text-2xl font-semibold">
          Customer details
        </h2>
        {d ? (
          <>
            <p className="mt-2 text-sm text-muted">
              Opening these details is recorded. Use them only for this visit.
            </p>
            <dl className="mt-3">
              <Row label="Name">{d.patientName}</Row>
              <Row label="Age group">{AGE_BAND_LABELS[d.patientAgeBand]}</Row>
              <Row label="Mobile number">
                <a
                  className="font-semibold text-sage-700 underline"
                  href={telHref(d.contactMobileE164)}
                >
                  Call {formatMobile(d.contactMobileE164)}
                </a>
              </Row>
              <Row label="Address">
                <span className="block whitespace-pre-line">{d.addressLine}</span>
                {d.landmark ? <span className="block">Landmark: {d.landmark}</span> : null}
                <span className="block">
                  {d.locality}, {d.pinCode}
                </span>
                <a
                  className="mt-2 inline-flex min-h-11 items-center text-sage-700 underline"
                  href={d.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open in maps (opens a new tab)
                </a>
              </Row>
              <Row label="Access instructions">{d.accessInstructions}</Row>
              <Row label="Concern">
                {d.concernLabel || d.concernText ? (
                  <>
                    {d.concernLabel ? <span className="block">{d.concernLabel}</span> : null}
                    {d.concernText ? (
                      <span className="block whitespace-pre-line">{d.concernText}</span>
                    ) : null}
                  </>
                ) : null}
              </Row>
              <Row label="Relevant condition">{d.existingCondition}</Row>
              <Row label="Accessibility needs">{d.accessibilityNeeds}</Row>
            </dl>
          </>
        ) : (
          <p className="mt-3 max-w-prose">
            The customer&apos;s name, address and contact details appear once the visit is
            confirmed, from shortly before the arrival window until a short time after the visit.
          </p>
        )}
      </section>

      {v.start ? (
        <section
          aria-labelledby="start"
          className="mt-10 rounded-lg border border-line bg-sand p-5"
        >
          <h2 id="start" className="text-2xl font-semibold">
            Start the visit
          </h2>
          <p className="mt-2">
            You can start from {formatIst(v.start.opensAt)} until {formatIst(v.start.closesAt)}.
          </p>
          {v.start.allowed ? (
            <ActionForm
              action={startVisitAction}
              submitLabel="Start visit"
              hidden={{ bookingId: v.id }}
            >
              <Checkbox name="suitabilityConfirmed" label={SUITABILITY_STATEMENT} />
            </ActionForm>
          ) : (
            <p className="mt-2 text-muted">{v.start.reason}</p>
          )}
        </section>
      ) : null}

      {v.complete ? (
        <section
          aria-labelledby="complete"
          className="mt-10 rounded-lg border border-line bg-sand p-5"
        >
          <h2 id="complete" className="text-2xl font-semibold">
            Complete the visit
          </h2>
          <p className="mt-2">
            Started {v.visitStartedAt ? formatIst(v.visitStartedAt) : ""}. You can complete it until{" "}
            {formatIst(v.complete.closesAt)}.
          </p>
          {v.complete.allowed ? (
            <ActionForm
              action={completeVisitAction}
              submitLabel="Complete visit"
              hidden={{ bookingId: v.id }}
            >
              <Select
                name="outcome"
                label="What happened?"
                options={[
                  { value: "", label: "Choose one" },
                  ...Object.entries(OUTCOME_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
              <Select
                name="deliveredServiceId"
                label='Service you provided (only for "Service provided")'
                options={[
                  { value: "", label: "Choose a service" },
                  ...v.approvedServices.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
              <TextArea
                name="reason"
                label="Short reason"
                required={false}
                maxLength={REASON_MAX}
                helper="Needed for “Not suitable, referred onward” and “Other”. Plain words, no medical records."
              />
              <fieldset className="flex flex-col gap-4 rounded-lg border border-line bg-paper p-4">
                <legend className="px-1 text-lg font-semibold">Payment</legend>
                <Select
                  name="paymentCollected"
                  label="Did the customer pay you?"
                  options={[
                    { value: "", label: "Choose one" },
                    { value: "yes", label: "Yes, payment collected" },
                    { value: "no", label: "No payment collected" },
                  ]}
                />
                <Field
                  name="amountRupees"
                  label="Amount received (rupees)"
                  inputMode="numeric"
                  required={false}
                  helper="For example 1200. Leave empty if no payment was collected."
                />
                <Select
                  name="method"
                  label="How they paid"
                  options={[
                    { value: "", label: "Choose one" },
                    ...Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({
                      value,
                      label,
                    })),
                  ]}
                />
                <Field
                  name="collectedAt"
                  label="When they paid (India time)"
                  type="datetime-local"
                  required={false}
                  defaultValue={istNowLocal(now)}
                />
                <Field
                  name="paymentNote"
                  label="Payment reference"
                  required={false}
                  helper={`For example the UPI reference. Up to ${PAYMENT_NOTE_MAX} characters. Never card details.`}
                />
                <TextArea
                  name="noPaymentReason"
                  label="Why no payment was collected"
                  required={false}
                  maxLength={NO_PAYMENT_REASON_MAX}
                  helper="Only if no payment was collected. No health details."
                />
              </fieldset>
              {v.notes !== null ? (
                <TextArea
                  name="visitNote"
                  label="Visit note"
                  required={false}
                  maxLength={VISIT_NOTE_MAX}
                  helper="Optional. Short and plain. Only you and a SOMATRIX administrator can read it."
                />
              ) : null}
            </ActionForm>
          ) : (
            <p className="mt-2 text-muted">{v.complete.reason}</p>
          )}
        </section>
      ) : null}

      {v.outcome ? (
        <section aria-labelledby="record" className="mt-10">
          <h2 id="record" className="text-2xl font-semibold">
            Visit record
          </h2>
          <dl className="mt-3">
            <Row label="Outcome">
              {OUTCOME_LABELS[v.outcome]}
              {v.deliveredServiceName ? ` · ${v.deliveredServiceName}` : ""}
              {v.outcomeReason ? (
                <span className="block whitespace-pre-line text-muted">{v.outcomeReason}</span>
              ) : null}
            </Row>
            <Row label="Completed">{v.completedAt ? formatIst(v.completedAt) : null}</Row>
            <Row label="Payment">
              {v.payment
                ? v.payment.collected && v.payment.method
                  ? `${formatRupees(v.payment.amountPaise)} by ${PAYMENT_METHOD_LABELS[v.payment.method]}${v.payment.collectedAt ? `, ${formatIst(v.payment.collectedAt)}` : ""}`
                  : `No payment collected: ${v.payment.noPaymentReason ?? ""}`
                : null}
            </Row>
          </dl>
        </section>
      ) : null}

      {v.notes !== null && (v.notes.length > 0 || v.canAddNote) ? (
        <section aria-labelledby="notes" className="mt-10">
          <h2 id="notes" className="text-2xl font-semibold">
            Your visit notes
          </h2>
          <p className="mt-2 text-sm text-muted">
            Only you and a SOMATRIX administrator can read these.
          </p>
          {v.notes.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-3">
              {v.notes.map((n) => (
                <li key={n.id} className="rounded-md border border-line bg-paper p-4">
                  <p className="text-sm text-muted">{formatIst(n.createdAt)}</p>
                  <p className="mt-1 whitespace-pre-line">{n.content}</p>
                </li>
              ))}
            </ul>
          ) : null}
          {v.canAddNote ? (
            <ActionForm
              action={addVisitNoteAction}
              submitLabel="Save note"
              secondary
              hidden={{ bookingId: v.id }}
            >
              <TextArea
                name="note"
                label="Add a note"
                maxLength={VISIT_NOTE_MAX}
                helper="Short and plain. Do not copy medical records."
              />
            </ActionForm>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="issue" className="mt-10">
        <h2 id="issue" className="text-2xl font-semibold">
          Raise an issue
        </h2>
        <p className="mt-2 max-w-prose">
          Tell the SOMATRIX team if you cannot attend, the address is a problem or you have a safety
          concern. This does not change the visit. The team will contact you. In an emergency, call
          112.
        </p>
        {v.openIssues.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1">
            {v.openIssues.map((i, n) => (
              <li key={n}>
                Open: {i.kind ? ISSUE_KIND_LABELS[i.kind] : "Issue"}, sent {formatIst(i.createdAt)}
              </li>
            ))}
          </ul>
        ) : null}
        <details className="mt-4 rounded-lg border border-line bg-sand p-4">
          <summary className="min-h-11 cursor-pointer font-semibold text-sage-700">
            Raise an issue about this visit
          </summary>
          <ActionForm
            action={raiseIssueAction}
            submitLabel="Send to the team"
            secondary
            hidden={{ bookingId: v.id }}
          >
            <Select
              name="kind"
              label="What is the issue?"
              options={[
                { value: "", label: "Choose one" },
                ...Object.entries(ISSUE_KIND_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
            <TextArea
              name="note"
              label="What happened"
              maxLength={ISSUE_NOTE_MAX}
              helper="Keep it short. No medical records."
            />
          </ActionForm>
        </details>
      </section>
    </PractitionerFrame>
  );
}
