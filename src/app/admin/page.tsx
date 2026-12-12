import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { requireRoleOr404 } from "@/server/auth/session";

/** ADMIN only. A REPRESENTATIVE gets the same 404 as anyone else (Part 7). */
export default function AdminHome() {
  return (
    <Suspense fallback={<Loading />}>
      <Home />
    </Suspense>
  );
}

const SECTIONS = [
  {
    heading: "Catalogue and coverage",
    links: [
      { href: "/admin/services", label: "Services and fee guidance" },
      { href: "/admin/concerns", label: "Concerns" },
      { href: "/admin/coverage", label: "Coverage areas (pin codes)" },
      { href: "/admin/practitioners", label: "Practitioners and verification" },
    ],
  },
  {
    heading: "People and settings",
    links: [
      { href: "/admin/users", label: "Staff accounts, roles and invitations" },
      { href: "/admin/settings", label: "Settings (charges, visibility window, travel buffer)" },
    ],
  },
  {
    heading: "Money",
    links: [
      { href: "/admin/charges", label: "Pending charges" },
      { href: "/admin/reconciliation", label: "Completed visits and amounts collected" },
    ],
  },
  {
    heading: "Inboxes and records",
    links: [
      { href: "/admin/messages", label: "Contact messages" },
      { href: "/admin/data-requests", label: "Data requests (privacy)" },
      { href: "/admin/feedback", label: "Customer feedback" },
      { href: "/admin/audit", label: "Audit log" },
    ],
  },
];

async function Home() {
  const { session } = await requireRoleOr404(["ADMIN"]);
  return (
    <StaffFrame session={session} title="Administration">
      <div className="mt-8 grid gap-8 md:grid-cols-2">
        {SECTIONS.map((s) => (
          <section
            key={s.heading}
            aria-labelledby={s.heading}
            className="rounded-lg border border-line bg-paper p-5"
          >
            <h2 id={s.heading} className="text-xl font-semibold">
              {s.heading}
            </h2>
            <ul className="mt-3 flex flex-col">
              {s.links.map((l) => (
                <li key={l.href}>
                  <Link
                    className="inline-flex min-h-11 items-center text-sage-700 underline"
                    href={l.href}
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </StaffFrame>
  );
}
