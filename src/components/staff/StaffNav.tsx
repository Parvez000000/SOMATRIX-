"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/Icon";
import type { Role } from "@/generated/prisma/enums";

import { activeStaffLink, type StaffNavGroup, staffNavFor } from "./staffNav";

function NavGroups({
  groups,
  currentHref,
  idPrefix,
}: {
  groups: readonly StaffNavGroup[];
  currentHref: string | null;
  idPrefix: string;
}) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((g) => {
        const headingId = `${idPrefix}-${g.heading.replace(/\W+/g, "-").toLowerCase()}`;
        return (
          <div key={g.heading}>
            <p id={headingId} className="px-3 text-sm font-bold text-muted">
              {g.heading}
            </p>
            <ul aria-labelledby={headingId} className="mt-1 flex flex-col gap-0.5">
              {g.links.map((l) => {
                const current = l.href === currentHref;
                return (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      aria-current={current ? "page" : undefined}
                      className={cx(
                        "flex min-h-11 items-center rounded-md border-l-4 px-3 py-2 leading-snug no-underline",
                        current
                          ? "border-sage-600 bg-sage-100 font-semibold text-ink"
                          : "border-transparent text-sage-700 hover:bg-sand hover:underline",
                      )}
                    >
                      {l.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Desktop: the grouped staff navigation in a column beside the page. */
export function StaffSidebar({ role }: { role: Role }) {
  const pathname = usePathname();
  const groups = staffNavFor(role);
  const current = activeStaffLink(groups, pathname);
  return (
    <nav aria-label="Staff" className="py-8 pr-4 pl-3">
      <NavGroups groups={groups} currentHref={current?.link.href ?? null} idPrefix="side" />
    </nav>
  );
}

/** Phone and tablet: a "Menu" button that opens the same groups, closes after navigating. */
export function StaffMobileMenu({ role }: { role: Role }) {
  const pathname = usePathname();
  const groups = staffNavFor(role);
  const current = activeStaffLink(groups, pathname);
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  const id = useId();
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="border-b border-line bg-cream px-5 py-2 sm:px-6">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-line bg-paper px-4 text-left"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon name={open ? "error" : "menu"} className="size-5 shrink-0" />
          <span className="font-semibold">Menu</span>
          {current ? (
            <span className="truncate text-muted">
              <span aria-hidden="true">· </span>
              {current.link.label}
            </span>
          ) : null}
        </span>
        <Icon
          name="chevronDown"
          className={cx("size-5 shrink-0 text-muted", open && "rotate-180")}
        />
      </button>
      <nav id={id} aria-label="Staff" hidden={!open} className="pt-4 pb-3">
        <NavGroups groups={groups} currentHref={current?.link.href ?? null} idPrefix="menu" />
      </nav>
    </div>
  );
}

/** The section a page belongs to, shown above its heading ("Bookings", "Money"). */
export function StaffSectionLabel({ role }: { role: Role }) {
  const pathname = usePathname();
  const current = activeStaffLink(staffNavFor(role), pathname);
  if (!current || current.group.heading === "Overview") return null;
  return <p className="text-sm font-bold text-clay-700">{current.group.heading}</p>;
}
