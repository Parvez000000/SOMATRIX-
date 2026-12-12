import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Checkbox, Field, TextArea } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { CopyMessage } from "@/components/staff/CopyMessage";
import { RevealContact } from "@/components/staff/RevealContact";
import { RevealVisitNotes } from "@/components/staff/RevealVisitNotes";
import { Flag, StaffFrame } from "@/components/staff/StaffFrame";
import { AGE_BAND_LABELS, STATUS_LABELS, TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import { formatRupees } from "@/lib/utils/money";
import { formatDateLong, formatIst, formatIstTime, istDateString } from "@/lib/utils/time";
import { getRequestContext } from "@/server/auth/context";
import { requireRoleOr404 } from "@/server/auth/session";
import { MESSAGE_TEMPLATE_LABELS } from "@/server/bookings/messages";
import { OUTCOME_LABELS, PAYMENT_METHOD_LABELS } from "@/server/bookings/visitFlow";
import { features } from "@/server/features";
import {
  ACTION_LABELS,
  type AvailableAction,
  CANCEL_REASON_LABELS,
  GUARD_MESSAGES,
} from "@/server/bookings/transitions";
import {
  getBookingDetailForStaff,
  listAssignableServices,
  NOTE_MAX,
  type StaffBookingDetailDTO,
} from "@/server/repositories/bookingOps";
import { getEligiblePractitioners } from "@/server/repositories/eligibility";
import { getMessageDrafts } from "@/server/repositories/opsMessages";
import type { EligibilityDTO } from "@/server/dto/practitioner";

import { logMessageSentAction, workflowAction } from "../../actions";

export default function OpsRequestPage(props: PageProps<"/ops/requests/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Request params={props.params} />
    </Suspense>
  );
}

const CHANNELS = [
  { value: "CALL", label: "Phone call" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "SMS", label: "SMS" },
  { value: "OTHER", label: "Other" },
];

const SLOTS = Object.entries(TIME_SLOT_LABELS).map(([value, label]) => ({ value, label }));

const AVAILABILITY_LABEL = {
  AVAILABLE: "Available at this time",
  UNAVAILABLE: "Not available at this time",
  NOT_SET: "Availability not set",
} as const;

function NoteField() {
  return (
    <TextArea
      name="note"
      label="Short note"
      required={false}
      maxLength={NOTE_MAX}
      helper="Optional. Do not copy medical records here."
    />
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-line py-2 sm:grid-cols-[14rem_1fr]">
      <dt className="font-semibold">{label}</dt>
      <dd>{children ?? <span className="text-muted">Not given</span>}</dd>
    </div>
  );
}

async function Request({ params }: { params: PageProps<"/ops/requests/[id]">["params"] }) {
  const { session, actor } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  const { id } = await params;
  const ctx = await getRequestContext();
  const b = await getBookingDetailForStaff(actor, id, ctx);
  if (!b) notFound();
  // Visit notes: ADMIN only, and hidden entirely when VISIT_NOTES_ENABLED is off.
  const showVisitNotes =
    session.role === "ADMIN" &&
    features.visitNotesEnabled() &&
    (b.status === "VISIT_IN_PROGRESS" || b.status === "COMPLETED");
  const needsPractitioners = b.actions.some(
    (a) => a.action === "ASSIGN" || a.action === "REASSIGN",
  );
  const [services, eligibility, drafts] = await Promise.all([
    listAssignableServices(actor),
    needsPractitioners
      ? getEligiblePractitioners(actor, b.id)
      : Promise.resolve([] as EligibilityDTO[]),
    getMessageDrafts(actor, b.id),
  ]);

  return (
    <StaffFrame session={session} title={`Request ${b.reference}`}>
      <p className="mt-2 text-lg">
        Status: <strong>{STATUS_LABELS[b.status]}</strong>
      </p>
      {b.possibleUrgent || b.possibleDuplicate || b.serviceNotOffered ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {b.possibleUrgent ? (
            <Flag tone="error">
              Possible urgent: if this may be an emergency, tell the customer to call 112
            </Flag>
          ) : null}
          {b.possibleDuplicate ? <Flag>Possible duplicate request</Flag> : null}
          {b.serviceNotOffered ? (
            <Flag>Service not offered was mentioned: do not promise it</Flag>
          ) : null}
        </div>
      ) : null}

      <div className="mt-8 grid gap-10 lg:grid-cols-[3fr_2fr]">
        <div>
          <section aria-labelledby="customer">
            <h2 id="customer" className="text-2xl font-semibold">
              Customer and visit
            </h2>
            <dl className="mt-3">
              <Row label="Name">{b.contactName}</Row>
              <Row label="Visit for">
                {b.bookingFor === "SELF" ? "Themselves" : `Someone else: ${b.patientName ?? ""}`} ·{" "}
                {AGE_BAND_LABELS[b.patientAgeBand]}
              </Row>
              <Row label="Account">{b.isGuest ? "Guest (no account)" : "Has an account"}</Row>
              <Row label="Mobile number">
                <RevealContact bookingId={b.id} field="mobile" />
              </Row>
              <Row label="Area">
                {b.locality}, {b.pinCode}{" "}
                {b.pinCovered ? null : <Flag tone="error">Not in active coverage</Flag>}
              </Row>
              <Row label="Address">
                <RevealContact bookingId={b.id} field="address" />
              </Row>
              <Row label="Preferred time">
                {formatDateLong(b.preferredDate)},{" "}
                {TIME_SLOT_LABELS[b.preferredTimeSlot].toLowerCase()}
                {b.timeFlexible ? " (flexible)" : ""}
              </Row>
              <Row label="Service">
                {b.service?.name ?? null}
                {b.requestedServiceName && b.service?.name !== b.requestedServiceName
                  ? ` (asked for ${b.requestedServiceName})`
                  : ""}
              </Row>
              <Row label="Fee guidance">
                {b.service &&
                (b.service.feeGuidanceMinPaise !== null || b.service.feeGuidanceMaxPaise !== null)
                  ? `${b.service.feeGuidanceMinPaise !== null ? formatRupees(b.service.feeGuidanceMinPaise) : "?"} to ${b.service.feeGuidanceMaxPaise !== null ? formatRupees(b.service.feeGuidanceMaxPaise) : "?"}`
                  : null}
              </Row>
              <Row label="Concern">{b.concernLabel}</Row>
              <Row label="Description">
                {b.concernText ? (
                  <span className="whitespace-pre-line">{b.concernText}</span>
                ) : null}
              </Row>
              <Row label="Existing condition or injury">
                {b.existingCondition ? (
                  <span className="whitespace-pre-line">{b.existingCondition}</span>
                ) : null}
              </Row>
              <Row label="Accessibility needs">{b.accessibilityNeeds}</Row>
            </dl>
          </section>

          <section aria-labelledby="booking" className="mt-10">
            <h2 id="booking" className="text-2xl font-semibold">
              Booking details
            </h2>
            <dl className="mt-3">
              <Row label="Sharing consent">
                {b.practitionerShareConsentAt
                  ? `Given ${b.practitionerShareConsentSource === "CALL" ? "on a call" : "on the form"}, ${formatIst(b.practitionerShareConsentAt)}`
                  : "Not given yet"}
              </Row>
              <Row label="Quoted fee">
                {b.quotedFeePaise !== null
                  ? `${formatRupees(b.quotedFeePaise)} (travel included)`
                  : null}
              </Row>
              <Row label="Practitioner">{b.practitioner?.displayName ?? null}</Row>
              <Row label="Arrival window">
                {b.arrivalWindowStart && b.arrivalWindowEnd
                  ? `${formatDateLong(istDateString(b.arrivalWindowStart))}, ${formatIstTime(b.arrivalWindowStart)} to ${formatIstTime(b.arrivalWindowEnd)}`
                  : null}
              </Row>
              <Row label="Customer acceptance">
                {b.acceptanceValid && b.customerAcceptedAt
                  ? `Recorded ${formatIst(b.customerAcceptedAt)}`
                  : "Not recorded"}
              </Row>
              {b.visit.startedAt ? (
                <Row label="Visit started">{formatIst(b.visit.startedAt)}</Row>
              ) : null}
              {b.visit.completedAt && b.visit.outcome ? (
                <Row label="Visit outcome">
                  {OUTCOME_LABELS[b.visit.outcome]}
                  {b.visit.deliveredServiceName ? ` · ${b.visit.deliveredServiceName}` : ""} ·{" "}
                  {formatIst(b.visit.completedAt)}
                  {b.visit.outcomeReason ? (
                    <span className="block whitespace-pre-line text-muted">
                      {b.visit.outcomeReason}
                    </span>
                  ) : null}
                </Row>
              ) : null}
              {b.visit.payment ? (
                <Row label="Payment recorded">
                  {b.visit.payment.amountPaise > 0 && b.visit.payment.method
                    ? `${formatRupees(b.visit.payment.amountPaise)} by ${PAYMENT_METHOD_LABELS[b.visit.payment.method]}${b.visit.payment.collectedAt ? `, ${formatIst(b.visit.payment.collectedAt)}` : ""}${b.visit.payment.note ? ` · ${b.visit.payment.note}` : ""}`
                    : `No payment collected: ${b.visit.payment.noPaymentReason ?? ""}`}
                </Row>
              ) : null}
              {showVisitNotes ? (
                <Row label="Visit notes">
                  <RevealVisitNotes bookingId={b.id} />
                </Row>
              ) : null}
              {b.cancelReason ? (
                <Row label="Cancelled because">{CANCEL_REASON_LABELS[b.cancelReason]}</Row>
              ) : null}
              {b.charges.length > 0 ? (
                <Row label="Charges">
                  {b.charges.map((c) => (
                    <span key={c.id} className="block">
                      {c.type === "CANCELLATION" ? "Cancellation" : "Rescheduling"}{" "}
                      {formatRupees(c.amountPaise)} · {c.status.toLowerCase()}
                    </span>
                  ))}
                </Row>
              ) : null}
              {b.openChangeRequests.length > 0 ? (
                <Row label="Customer change requests">
                  {b.openChangeRequests.map((c) => (
                    <span key={c.id} className="block">
                      {c.type === "CANCEL" ? "Asked to cancel" : "Asked to reschedule"},{" "}
                      {formatIst(c.createdAt)}.{" "}
                      <a className="text-sage-700 underline" href="/ops/changes">
                        Handle in change requests
                      </a>
                    </span>
                  ))}
                </Row>
              ) : null}
            </dl>
          </section>

          <section aria-labelledby="history" className="mt-10">
            <h2 id="history" className="text-2xl font-semibold">
              History
            </h2>
            <ol className="mt-3 flex flex-col gap-2">
              {[
                ...b.events.map((e) => ({
                  at: e.at,
                  text: e.toStatus
                    ? `${e.fromStatus ? `${STATUS_LABELS[e.fromStatus]} to ` : ""}${STATUS_LABELS[e.toStatus]}`
                    : e.type.toLowerCase().replace(/_/g, " "),
                  who: e.actorName ?? e.actorRole.toLowerCase(),
                  note: e.note,
                })),
                ...b.communications.map((c) => ({
                  at: c.at,
                  text: `${c.direction === "INBOUND" ? "Incoming" : "Outgoing"} ${CHANNELS.find((x) => x.value === c.channel)?.label.toLowerCase()}`,
                  who: c.byName ?? "staff",
                  note: c.note,
                })),
              ]
                .sort((x, y) => x.at.getTime() - y.at.getTime())
                .map((item, i) => (
                  <li key={i} className="border-l-2 border-line pl-3">
                    <p>
                      <span className="text-muted">{formatIst(item.at)}</span> · {item.text} ·{" "}
                      {item.who}
                    </p>
                    {item.note ? (
                      <p className="whitespace-pre-line text-muted">{item.note}</p>
                    ) : null}
                  </li>
                ))}
            </ol>
          </section>
        </div>

        <div>
          <section aria-labelledby="next" className="rounded-lg border border-line bg-sand p-5">
            <h2 id="next" className="text-2xl font-semibold">
              Next steps
            </h2>
            {b.actions.length === 0 ? (
              <p className="mt-3">No actions are possible at this status.</p>
            ) : null}
            {b.actions.map((a) => (
              <ActionBlock
                key={a.action}
                a={a}
                b={b}
                services={services}
                eligibility={eligibility}
              />
            ))}
          </section>

          <section aria-labelledby="messages" className="mt-8">
            <h2 id="messages" className="text-2xl font-semibold">
              Messages to send
            </h2>
            <p className="mt-2 text-muted">
              Copy, send by call or WhatsApp yourself, then log it. Messages never include health
              details or the full address.
            </p>
            {drafts.map((d) => (
              <div key={d.template} className="mt-5 rounded-lg border border-line bg-paper p-4">
                <CopyMessage text={d.text} label={MESSAGE_TEMPLATE_LABELS[d.template]} />
                <ActionForm
                  action={logMessageSentAction}
                  submitLabel="Log as sent"
                  secondary
                  hidden={{ bookingId: b.id, template: d.template }}
                >
                  <Select
                    name="channel"
                    label="Sent by"
                    options={CHANNELS.filter((c) => c.value !== "OTHER")}
                    defaultValue="WHATSAPP"
                  />
                </ActionForm>
              </div>
            ))}
          </section>
        </div>
      </div>
    </StaffFrame>
  );
}

function ActionBlock({
  a,
  b,
  services,
  eligibility,
}: {
  a: AvailableAction;
  b: StaffBookingDetailDTO;
  services: { id: string; name: string }[];
  eligibility: EligibilityDTO[];
}) {
  const hidden = { bookingId: b.id, action: a.action };
  const blocked = a.blockedBy.length > 0;
  return (
    <details
      className="mt-4 rounded-md border border-line bg-paper p-4"
      open={!blocked && (a.action === "CLAIM" || a.action === "CONFIRM")}
    >
      <summary className="min-h-11 cursor-pointer text-lg font-semibold text-sage-700">
        {ACTION_LABELS[a.action]}
      </summary>
      {blocked ? (
        <ul className="mt-2 list-disc pl-6 text-warning">
          {a.blockedBy.map((c) => (
            <li key={c}>{GUARD_MESSAGES[c]}</li>
          ))}
        </ul>
      ) : null}
      {!blocked ? (
        <ActionFields a={a} b={b} services={services} eligibility={eligibility} hidden={hidden} />
      ) : null}
    </details>
  );
}

function ActionFields({
  a,
  b,
  services,
  eligibility,
  hidden,
}: {
  a: AvailableAction;
  b: StaffBookingDetailDTO;
  services: { id: string; name: string }[];
  eligibility: EligibilityDTO[];
  hidden: Record<string, string>;
}) {
  switch (a.action) {
    case "CLAIM":
      return (
        <ActionForm action={workflowAction} submitLabel="Claim request" hidden={hidden}>
          <NoteField />
        </ActionForm>
      );
    case "LOG_COMMUNICATION":
      return (
        <ActionForm
          action={workflowAction}
          submitLabel="Save to the communication log"
          hidden={hidden}
        >
          <Select name="channel" label="How" options={CHANNELS} defaultValue="CALL" />
          <Select
            name="direction"
            label="Direction"
            options={[
              { value: "OUTBOUND", label: "We contacted them" },
              { value: "INBOUND", label: "They contacted us" },
            ]}
          />
          <TextArea
            name="note"
            label="What was said"
            maxLength={NOTE_MAX}
            helper="Keep it short. No medical records."
          />
        </ActionForm>
      );
    case "SET_SERVICE":
      return (
        <ActionForm action={workflowAction} submitLabel="Set service" hidden={hidden}>
          <Select
            name="serviceId"
            label="Service"
            options={[
              { value: "", label: "Choose a service" },
              ...services.map((s) => ({ value: s.id, label: s.name })),
            ]}
            defaultValue={b.service?.id ?? ""}
          />
          <NoteField />
        </ActionForm>
      );
    case "RECORD_CONSENT":
      return (
        <ActionForm action={workflowAction} submitLabel="Record consent" hidden={hidden}>
          <Checkbox
            name="confirmed"
            label="Customer agreed to share booking details with the practitioner (on this call)."
          />
          <NoteField />
        </ActionForm>
      );
    case "SET_FEE":
      return (
        <ActionForm action={workflowAction} submitLabel="Save fee" hidden={hidden}>
          <Field
            name="feeRupees"
            label="Quoted fee in rupees"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={b.quotedFeePaise !== null ? String(b.quotedFeePaise / 100) : undefined}
            helper={
              b.service &&
              (b.service.feeGuidanceMinPaise !== null || b.service.feeGuidanceMaxPaise !== null)
                ? `Guidance for ${b.service.name}: ${b.service.feeGuidanceMinPaise !== null ? formatRupees(b.service.feeGuidanceMinPaise) : "?"} to ${b.service.feeGuidanceMaxPaise !== null ? formatRupees(b.service.feeGuidanceMaxPaise) : "?"}. Travel is included. A fee outside the guidance is allowed and recorded in the audit log.`
                : "Travel is included. There is no separate travel charge."
            }
          />
          <NoteField />
        </ActionForm>
      );
    case "MARK_AVAILABILITY_CHECKED":
      return (
        <ActionForm action={workflowAction} submitLabel="Mark availability checked" hidden={hidden}>
          <p>
            Confirm the area is covered and a practitioner is likely to be free at the preferred
            time.
          </p>
          <NoteField />
        </ActionForm>
      );
    case "ASSIGN":
    case "REASSIGN": {
      const eligible = eligibility.filter((e) => e.eligible);
      const ineligible = eligibility.filter((e) => !e.eligible);
      const defaultDate = b.arrivalWindowStart
        ? istDateString(b.arrivalWindowStart)
        : b.preferredDate;
      return (
        <>
          {eligible.length === 0 ? (
            <p className="mt-2 text-warning">
              No practitioner can be assigned at the preferred time right now.
            </p>
          ) : null}
          <ActionForm
            action={workflowAction}
            submitLabel={a.action === "ASSIGN" ? "Assign practitioner" : "Reassign"}
            hidden={hidden}
            confirm={
              a.action === "REASSIGN"
                ? "The customer must accept the practitioner, fee and window again before the visit can be confirmed."
                : undefined
            }
          >
            <Select
              name="practitionerId"
              label="Practitioner"
              options={[
                { value: "", label: "Choose a practitioner" },
                ...eligible.map((e) => ({
                  value: e.practitionerId,
                  label: `${e.displayName} (${AVAILABILITY_LABEL[e.availability].toLowerCase()})`,
                })),
              ]}
              defaultValue={b.practitioner?.id ?? ""}
            />
            <Field
              name="windowDate"
              label="Visit date"
              type="date"
              defaultValue={defaultDate}
              helper="India time."
            />
            <Field
              name="windowStart"
              label="Arrival window starts"
              type="time"
              helper="For example 10:00."
            />
            <Field
              name="windowEnd"
              label="Arrival window ends"
              type="time"
              helper="30 minutes to 4 hours after the start."
            />
            <Checkbox
              name="availabilityOverride"
              label="If the practitioner is not available or has not set availability: I have agreed this time with them by phone (recorded in the audit log)."
            />
            <NoteField />
          </ActionForm>
          {ineligible.length > 0 ? (
            <details className="mt-4">
              <summary className="min-h-11 cursor-pointer text-sage-700 underline">
                Practitioners who cannot be assigned ({ineligible.length})
              </summary>
              <ul className="mt-2 flex flex-col gap-2">
                {ineligible.map((e) => (
                  <li key={e.practitionerId}>
                    <strong>{e.displayName}</strong>
                    <ul className="list-disc pl-6 text-muted">
                      {e.reasons.map((r) => (
                        <li key={r.code}>{r.message}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      );
    }
    case "RECORD_ACCEPTANCE":
      return (
        <ActionForm action={workflowAction} submitLabel="Record acceptance" hidden={hidden}>
          <p>
            Tell the customer the practitioner&apos;s name and verified credentials, the fee and the
            arrival window. Record acceptance only once they agree.
          </p>
          <Checkbox
            name="confirmed"
            label="The customer accepted this practitioner, the fee and the arrival window."
          />
          <NoteField />
        </ActionForm>
      );
    case "CONFIRM":
      return (
        <ActionForm action={workflowAction} submitLabel="Confirm visit" hidden={hidden}>
          <p>The customer&apos;s tracking page will then show the confirmed details.</p>
          <NoteField />
        </ActionForm>
      );
    case "MARK_RESCHEDULED":
      return (
        <ActionForm
          action={workflowAction}
          submitLabel="Reschedule"
          hidden={hidden}
          secondary
          confirm="The practitioner and arrival window will be removed, and the visit will need to be assigned and accepted again. No charge is created."
        >
          <Field
            name="newDate"
            label="New preferred date"
            type="date"
            required={false}
            helper="Leave empty if the new time is not agreed yet."
          />
          <Select
            name="newTimeSlot"
            label="New time of day"
            options={[{ value: "", label: "Not agreed yet" }, ...SLOTS]}
          />
          <NoteField />
        </ActionForm>
      );
    case "PROPOSE_NEW_TIME":
      return (
        <ActionForm action={workflowAction} submitLabel="Save new time" hidden={hidden}>
          <Field name="newDate" label="New preferred date" type="date" />
          <Select name="newTimeSlot" label="Time of day" options={SLOTS} />
          <NoteField />
        </ActionForm>
      );
    case "CANCEL":
      return (
        <ActionForm
          action={workflowAction}
          submitLabel="Cancel request"
          hidden={hidden}
          secondary
          confirm="This cannot be undone. No charge is created when our team cancels."
        >
          <Select
            name="reason"
            label="Reason"
            options={[
              { value: "", label: "Choose a reason" },
              ...Object.entries(CANCEL_REASON_LABELS).map(([value, label]) => ({ value, label })),
            ]}
          />
          <NoteField />
        </ActionForm>
      );
    default:
      return null;
  }
}
