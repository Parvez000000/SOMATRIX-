import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { staffNavFor } from "@/components/staff/staffNav";
import { cx } from "@/components/ui/cx";
import { requireRoleOr404 } from "@/server/auth/session";
import { getAdminOverview } from "@/server/repositories/overview";

/** ADMIN only. A REPRESENTATIVE gets the same 404 as anyone else (Part 7). */
export default function AdminHome() {
  return (
    <Suspense fallback={<Loading />}>
      <Home />
    </Suspense>
  );
}

/** One line under each link, so the overview says what each page is for. */
const DESCRIPTIONS: Record<string, string> = {
  "/ops": "Open requests, oldest first. Call, check, assign and confirm.",
  "/ops/changes": "Customers asking to cancel or reschedule.",
  "/ops/issues": "Practitioner issues, services not offered, credentials running out.",
  "/ops/practitioners": "Who is free when, and time off.",
  "/admin/practitioners": "Identity, credentials, service approvals and areas covered.",
  "/admin/services": "What practitioners provide, publishing and fee guidance.",
  "/admin/concerns": "The reasons customers can choose when booking.",
  "/admin/coverage": "Pin codes we accept, one by one or imported.",
  "/admin/charges": "Cancellation and rescheduling charges to collect or waive.",
  "/admin/reconciliation": "Completed visits and what practitioners collected.",
  "/admin/messages": "Messages sent from the contact page.",
  "/admin/feedback": "Ratings and comments after visits. Viewing is recorded.",
  "/admin/data-requests": "Privacy requests to see, correct or delete data.",
  "/admin/users": "Invite staff, change roles, activate or deactivate.",
  "/admin/settings": "Charges, the visibility window and the travel buffer.",
  "/admin/audit": "Who did what, and every view of contact details.",
};

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many;
}

async function Home() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const o = await getAdminOverview(actor);
  const attention = [
    {
      href: "/ops?status=REQUEST_RECEIVED",
      count: o.newRequests,
      label: plural(o.newRequests, "new request to call", "new requests to call"),
    },
    {
      href: "/ops",
      count: o.openRequests,
      label: plural(o.openRequests, "open request in total", "open requests in total"),
    },
    {
      href: "/ops/changes",
      count: o.openChangeRequests,
      label: plural(o.openChangeRequests, "change request", "change requests"),
    },
    {
      href: "/ops/issues",
      count: o.openIssues,
      label: plural(o.openIssues, "open issue", "open issues"),
    },
    {
      href: "/admin/charges",
      count: o.pendingCharges,
      label: plural(o.pendingCharges, "pending charge", "pending charges"),
    },
    {
      href: "/admin/messages",
      count: o.newMessages,
      label: plural(o.newMessages, "new contact message", "new contact messages"),
    },
    {
      href: "/admin/data-requests",
      count: o.openDataRequests,
      label: plural(o.openDataRequests, "open data request", "open data requests"),
    },
  ];
  const groups = staffNavFor("ADMIN").filter((g) => g.heading !== "Overview");
  return (
    <StaffFrame
      session={session}
      title="Admin overview"
      intro="What is waiting for the team, and every part of the admin area in one place."
    >
      <section aria-labelledby="attention" className="mt-8">
        <h2 id="attention" className="text-2xl font-semibold">
          Waiting now
        </h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {attention.map((a) => (
            <li key={a.href}>
              <Link
                href={a.href}
                className={cx(
                  "flex min-h-11 items-baseline gap-3 rounded-lg border px-4 py-3 no-underline hover:border-sage-600",
                  a.count > 0 ? "border-line bg-paper" : "border-line bg-cream",
                )}
              >
                <span
                  className={cx(
                    "font-serif text-3xl font-semibold tabular-nums",
                    a.count > 0 ? "text-clay-700" : "text-muted",
                  )}
                >
                  {a.count}
                </span>
                <span className={cx("underline", a.count > 0 ? "text-sage-700" : "text-muted")}>
                  {a.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="areas" className="mt-12">
        <h2 id="areas" className="text-2xl font-semibold">
          All areas
        </h2>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          {groups.map((g) => {
            const id = `area-${g.heading.replace(/\W+/g, "-").toLowerCase()}`;
            return (
              <section
                key={g.heading}
                aria-labelledby={id}
                className="rounded-lg border border-line bg-paper p-5"
              >
                <h3 id={id} className="text-xl font-semibold">
                  {g.heading}
                </h3>
                <ul className="mt-2 flex flex-col divide-y divide-line">
                  {g.links.map((l) => (
                    <li key={l.href} className="py-2">
                      <Link
                        className="inline-flex min-h-11 items-center font-semibold text-sage-700 underline"
                        href={l.href}
                      >
                        {l.label}
                      </Link>
                      {DESCRIPTIONS[l.href] ? (
                        <p className="text-muted">{DESCRIPTIONS[l.href]}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </section>
    </StaffFrame>
  );
}
