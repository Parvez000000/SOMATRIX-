import Link from "next/link";
import type { ReactNode } from "react";

import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";

const LINKS = [
  { href: "/practitioner", label: "My visits" },
  { href: "/practitioner/availability", label: "My availability" },
  { href: "/practitioner/profile", label: "My profile and credentials" },
];

/** The frame for /practitioner pages: who is signed in, portal navigation, main area. */
export function PractitionerFrame({
  name,
  title,
  intro,
  children,
}: {
  name: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <SignedInBar name={name} roleLabel={ROLE_LABELS.PRACTITIONER} />
      <nav aria-label="Practitioner" className="border-b border-line bg-cream px-6 py-2">
        <ul className="mx-auto flex max-w-3xl flex-wrap gap-x-6">
          {LINKS.map((l) => (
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
      <main id="main" className="mx-auto max-w-3xl px-6 py-10 text-ink">
        <h1 className="text-3xl font-semibold">{title}</h1>
        {intro ? <div className="mt-3 max-w-prose text-muted">{intro}</div> : null}
        {children}
      </main>
    </>
  );
}
