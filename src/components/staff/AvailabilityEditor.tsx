/**
 * Weekly times and date changes for one practitioner. Used on the
 * practitioner's own page, the operations pages and the admin record page.
 * Times are India time (Asia/Kolkata).
 */
import {
  addExceptionAction,
  addRuleAction,
  removeExceptionAction,
  removeRuleAction,
} from "@/app/_actions/availability";
import { Field, Form, Hidden } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { formatMinute } from "@/lib/utils/time";
import type { AvailabilityDTO } from "@/server/dto/practitioner";

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const WEEKDAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({
  value: String(d),
  label: WEEKDAYS[d]!,
}));

const KIND_OPTIONS = [
  { value: "UNAVAILABLE", label: "Not available" },
  { value: "EXTRA_AVAILABLE", label: "Extra time available" },
];

function range(start: number | null, end: number | null): string {
  return start === null || end === null
    ? "whole day"
    : `${formatMinute(start)} to ${formatMinute(end)}`;
}

export function AvailabilityEditor({ availability }: { availability: AvailabilityDTO }) {
  const { practitionerId, rules, exceptions } = availability;
  return (
    <div>
      <h3 className="mt-6 text-xl font-semibold">Weekly times</h3>
      <p className="mt-1 text-[#596459]">India time. Add one line per block of time.</p>
      {rules.length === 0 ? (
        <p className="mt-3">No weekly times yet.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {rules.map((r) => (
            <li key={r.id} className="rounded-lg border border-[#DDD3C3] bg-[#FFFDF9] px-4 py-2">
              <span className="font-semibold">{WEEKDAYS[r.weekday]}</span>{" "}
              {range(r.startMinute, r.endMinute)}
              {r.validFrom || r.validUntil
                ? ` (${r.validFrom ? `from ${r.validFrom}` : ""}${r.validFrom && r.validUntil ? " " : ""}${r.validUntil ? `until ${r.validUntil}` : ""})`
                : ""}
              <Form action={removeRuleAction} submitLabel="Remove" secondary>
                <Hidden name="id" value={r.id} />
              </Form>
            </li>
          ))}
        </ul>
      )}
      <details className="mt-4">
        <summary className="min-h-11 cursor-pointer text-[#3E5849] underline">
          Add a weekly time
        </summary>
        <Form action={addRuleAction} submitLabel="Add weekly time">
          <Hidden name="practitionerId" value={practitionerId} />
          <Select name="weekday" label="Day" options={WEEKDAY_OPTIONS} />
          <Field name="start" label="From" type="time" />
          <Field name="end" label="To" type="time" />
          <Field name="validFrom" label="Starting on" type="date" required={false} />
          <Field name="validUntil" label="Ending on" type="date" required={false} />
        </Form>
      </details>

      <h3 className="mt-8 text-xl font-semibold">Date changes</h3>
      <p className="mt-1 text-[#596459]">Leave the times empty for the whole day.</p>
      {exceptions.length === 0 ? (
        <p className="mt-3">No date changes.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {exceptions.map((x) => (
            <li key={x.id} className="rounded-lg border border-[#DDD3C3] bg-[#FFFDF9] px-4 py-2">
              <span className="font-semibold">{x.date}</span>{" "}
              {x.kind === "UNAVAILABLE" ? "Not available" : "Extra time available"},{" "}
              {range(x.startMinute, x.endMinute)}
              <Form action={removeExceptionAction} submitLabel="Remove" secondary>
                <Hidden name="id" value={x.id} />
              </Form>
            </li>
          ))}
        </ul>
      )}
      <details className="mt-4">
        <summary className="min-h-11 cursor-pointer text-[#3E5849] underline">
          Add a date change
        </summary>
        <Form action={addExceptionAction} submitLabel="Add date change">
          <Hidden name="practitionerId" value={practitionerId} />
          <Field name="date" label="Date" type="date" />
          <Select name="kind" label="Change" options={KIND_OPTIONS} />
          <Field name="start" label="From" type="time" required={false} />
          <Field name="end" label="To" type="time" required={false} />
        </Form>
      </details>
    </div>
  );
}
