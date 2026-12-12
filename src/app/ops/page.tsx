import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { Flag, StaffFrame } from "@/components/staff/StaffFrame";
import { STATUS_LABELS, TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import { formatDateLong, formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import {
  listAssignableServices,
  listRequestQueue,
  parseQueueFilters,
} from "@/server/repositories/bookingOps";

/**
 * The request queue. Filters travel in the query string and hold only a
 * status, a service id, a pin code or a locality (an area, never a person).
 */
export default function OpsQueuePage(props: PageProps<"/ops">) {
  return (
    <Suspense fallback={<Loading />}>
      <Queue searchParams={props.searchParams} />
    </Suspense>
  );
}

const FLAG_OPTIONS = [
  { value: "", label: "Any" },
  { value: "duplicate", label: "Possible duplicate" },
  { value: "urgent", label: "Possible urgent" },
  { value: "notOffered", label: "Service not offered" },
];

const SELECT =
  "min-h-11 rounded-md border border-field-border bg-paper px-3 py-2 focus-visible:outline-3 focus-visible:outline-sage-700";

async function Queue({ searchParams }: { searchParams: PageProps<"/ops">["searchParams"] }) {
  const { session, actor } = await requireRoleOr404(["ADMIN", "REPRESENTATIVE"]);
  const filters = parseQueueFilters(await searchParams);
  const [rows, services] = await Promise.all([
    listRequestQueue(actor, filters),
    listAssignableServices(actor),
  ]);
  return (
    <StaffFrame
      session={session}
      title="Request queue"
      intro="Open requests, oldest first. Times are in India time. Contact details are shown only inside a request, and every view is recorded."
    >
      <form
        method="get"
        className="mt-6 grid gap-4 rounded-lg border border-line bg-paper p-5 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="f-status" className="font-semibold">
            Status
          </label>
          <select
            id="f-status"
            name="status"
            defaultValue={filters.status ?? ""}
            className={SELECT}
          >
            <option value="">All open requests</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="f-service" className="font-semibold">
            Service
          </label>
          <select
            id="f-service"
            name="serviceId"
            defaultValue={filters.serviceId ?? ""}
            className={SELECT}
          >
            <option value="">Any</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="f-area" className="font-semibold">
            Pin code or locality
          </label>
          <input
            id="f-area"
            name="area"
            defaultValue={filters.area ?? ""}
            autoComplete="off"
            className={SELECT}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="f-flag" className="font-semibold">
            Flag
          </label>
          <select id="f-flag" name="flag" defaultValue={filters.flag ?? ""} className={SELECT}>
            {FLAG_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
          <button
            type="submit"
            className="min-h-11 rounded-md bg-sage-600 px-5 py-2 font-semibold text-white hover:bg-sage-700"
          >
            Apply filters
          </button>
          <Link className="text-sage-700 underline" href="/ops">
            Clear filters
          </Link>
        </div>
      </form>

      <p className="mt-6" role="status">
        {rows.length === 0
          ? "No requests match."
          : `${rows.length} request${rows.length === 1 ? "" : "s"}.`}
      </p>
      <ul className="mt-4 flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.id} className="rounded-lg border border-line bg-paper p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Link
                className="text-lg font-semibold text-sage-700 underline"
                href={`/ops/requests/${r.id}`}
              >
                {r.reference}
              </Link>
              <span className="font-semibold">{STATUS_LABELS[r.status]}</span>
            </div>
            <p className="mt-1">
              {r.serviceName ?? "Not sure, help me choose"}
              {r.concernLabel ? ` · ${r.concernLabel}` : ""}
            </p>
            <p className="text-muted">
              {r.locality}, {r.pinCode} · Preferred {formatDateLong(r.preferredDate)},{" "}
              {TIME_SLOT_LABELS[r.preferredTimeSlot].toLowerCase()} · Received{" "}
              {formatIst(r.createdAt)}
            </p>
            {r.possibleUrgent ||
            r.possibleDuplicate ||
            r.serviceNotOffered ||
            r.openChangeRequests > 0 ? (
              <p className="mt-2 flex flex-wrap gap-2">
                {r.possibleUrgent ? <Flag tone="error">Possible urgent</Flag> : null}
                {r.possibleDuplicate ? <Flag>Possible duplicate</Flag> : null}
                {r.serviceNotOffered ? <Flag>Service not offered</Flag> : null}
                {r.openChangeRequests > 0 ? <Flag tone="info">Customer change request</Flag> : null}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </StaffFrame>
  );
}
