"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cx } from "@/components/ui/cx";

const LINKS = [
  { href: "/account", label: "Your visit requests" },
  { href: "/account/privacy", label: "Privacy and your data" },
  { href: "/security", label: "Sign-in and security" },
] as const;

/** "Your visit requests" also covers a request's own pages and its receipt. */
function isCurrent(pathname: string, href: string): boolean {
  if (href === "/account")
    return pathname === "/account" || pathname.startsWith("/account/requests");
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The links between the customer account pages, shown as soft tabs. */
export function AccountNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Your account" data-print-hide>
      <ul className="flex flex-wrap gap-2">
        {LINKS.map((link) => {
          const current = isCurrent(pathname, link.href);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={current ? "page" : undefined}
                className={cx(
                  "inline-flex min-h-11 items-center rounded-md border px-4 font-semibold whitespace-nowrap no-underline",
                  current
                    ? "border-sage-600 bg-paper text-sage-700 underline decoration-clay-600 decoration-2 underline-offset-8"
                    : "border-line bg-cream text-ink hover:border-sage-600 hover:text-sage-700",
                )}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
