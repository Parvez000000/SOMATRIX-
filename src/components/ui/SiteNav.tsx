"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useId, useState } from "react";

import { cx } from "./cx";
import { Icon } from "./Icon";

function isCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const current = isCurrent(pathname, href);
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cx(
        "inline-flex min-h-11 items-center rounded-sm px-3 font-semibold text-ink decoration-clay-600 decoration-2 underline-offset-8 hover:text-sage-700 hover:underline",
        current && "underline",
      )}
    >
      {children}
    </Link>
  );
}

/** Phone and tablet menu: a plain disclosure button, closes after navigating. */
export function MobileMenu({ items }: { items: readonly { href: string; label: string }[] }) {
  const pathname = usePathname();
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
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 min-w-11 items-center gap-2 rounded-sm border border-line bg-paper px-3 font-semibold text-ink"
      >
        <Icon name={open ? "error" : "menu"} className="size-5" />
        <span>Menu</span>
      </button>
      <nav
        id={id}
        aria-label="Main"
        hidden={!open}
        className="absolute inset-x-0 z-30 mt-3 border-y border-line bg-paper px-5 pb-6 sm:px-8"
      >
        <ul className="mx-auto flex max-w-6xl flex-col divide-y divide-line">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
                className="flex min-h-13 items-center justify-between py-3 text-lg font-semibold text-ink aria-[current=page]:text-sage-700"
              >
                {item.label}
                <Icon name="arrowRight" className="size-5 text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
