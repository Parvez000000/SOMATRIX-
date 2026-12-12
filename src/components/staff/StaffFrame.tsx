import Link from "next/link";
import type { ReactNode } from "react";

import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import type { Role } from "@/generated/prisma/enums";

const OPS_LINKS = [
  { href: "/ops", label: "Request queue" },
  { href: "/ops/changes", label: "Change requests" },
  { href: "/ops/issues", label: "Issues and credentials" },
  { href: "/ops/practitioners", label: "Practitioner availability" },
];

const ADMIN_LINKS = [{ href: "/admin", label: "Administration" }];

/** The frame for /ops and /admin pages: who is signed in, staff navigation, a wide main area. */
export function StaffFrame({
  session,
  title,
  intro,
  children,
}: {
  session: { name: string; role: Role };
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  const links = session.role === "ADMIN" ? [...OPS_LINKS, ...ADMIN_LINKS] : OPS_LINKS;
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <nav aria-label="Staff" className="border-b border-line bg-cream px-6 py-2">
        <ul className="mx-auto flex max-w-5xl flex-wrap gap-x-6">
          {links.map((l) => (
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
      </nav>
      <main id="main" className="mx-auto max-w-5xl px-6 py-10 text-ink">
        <h1 className="text-3xl font-semibold">{title}</h1>
        {intro ? <div className="mt-3 max-w-prose text-muted">{intro}</div> : null}
        {children}
      </main>
    </>
  );
}

export function Flag({
  children,
  tone = "warning",
}: {
  children: ReactNode;
  tone?: "warning" | "error" | "info";
}) {
  const cls =
    tone === "error"
      ? "border-error bg-error-bg text-error"
      : tone === "info"
        ? "border-line bg-sky-100 text-ink"
        : "border-warning bg-warning-bg text-warning";
  return (
    <span className={`inline-block rounded-sm border px-2 py-0.5 text-sm font-semibold ${cls}`}>
      {children}
    </span>
  );
}
