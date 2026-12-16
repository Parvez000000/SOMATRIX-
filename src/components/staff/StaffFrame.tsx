import Link from "next/link";
import type { ReactNode } from "react";

import { logoutAction } from "@/app/_actions/auth";
import { ROLE_LABELS } from "@/components/SignedInBar";
import { LogoMark } from "@/components/ui/Logo";
import type { Role } from "@/generated/prisma/enums";
import { publicEnv } from "@/lib/public-env";

import { StaffMobileMenu, StaffSectionLabel, StaffSidebar } from "./StaffNav";

/**
 * The frame for /ops and /admin pages: a top bar with who is signed in, the
 * grouped staff navigation (a sidebar on wide screens, a menu button on
 * phones and tablets) and a page header. Showing a link is not access: every
 * page and action checks the role on the server.
 */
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
  const home = session.role === "ADMIN" ? "/admin" : "/ops";
  return (
    <>
      <header data-print-hide className="border-b border-line bg-sand text-ink">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-2 sm:px-6">
          <Link
            href={home}
            className="inline-flex min-h-11 items-center gap-2.5 rounded-sm text-ink no-underline"
          >
            <LogoMark className="size-8 shrink-0" />
            <span className="font-serif text-lg font-semibold tracking-[0.08em]">
              {publicEnv.NEXT_PUBLIC_SITE_NAME}
            </span>
            <span className="rounded-sm border border-line bg-paper px-2 py-0.5 text-sm font-semibold text-muted">
              Staff area
            </span>
          </Link>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <p className="text-muted">
              <strong className="font-semibold text-ink">{session.name}</strong> (
              {ROLE_LABELS[session.role]})
            </p>
            <Link
              className="inline-flex min-h-11 items-center text-sage-700 underline"
              href="/security"
            >
              Sign-in and security
            </Link>
            <form action={logoutAction}>
              <button type="submit" className="min-h-11 text-sage-700 underline">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <div data-print-hide className="lg:hidden">
        <StaffMobileMenu role={session.role} />
      </div>
      <div className="lg:grid lg:min-h-screen lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside data-print-hide className="hidden border-r border-line bg-paper lg:block">
          <StaffSidebar role={session.role} />
        </aside>
        <main id="main" className="min-w-0 px-5 pt-8 pb-16 text-ink sm:px-8 lg:px-12 lg:pt-10">
          <div className="max-w-5xl">
            <div className="border-b border-line pb-6">
              <StaffSectionLabel role={session.role} />
              <h1 className="mt-1 text-3xl font-semibold">{title}</h1>
              {intro ? <div className="mt-3 max-w-prose text-muted">{intro}</div> : null}
            </div>
            {children}
          </div>
        </main>
      </div>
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
