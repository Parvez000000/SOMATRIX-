import Link from "next/link";

import { publicEnv } from "@/lib/public-env";

/** Wordmark with a small hand-drawn mark (a doorway with a sprig). */
export function Logo({ tagline = false }: { tagline?: boolean }) {
  return (
    <Link
      href="/"
      className="group inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-sm text-ink no-underline"
    >
      <LogoMark className="size-9 shrink-0" />
      <span className="flex flex-col leading-none">
        <span className="font-serif text-xl font-semibold tracking-[0.08em]">
          {publicEnv.NEXT_PUBLIC_SITE_NAME}
        </span>
        {tagline ? (
          <span className="mt-1 whitespace-nowrap text-sm text-muted">Care That Comes to You.</span>
        ) : null}
      </span>
    </Link>
  );
}

/** The doorway-and-sprig mark on its own, drawn at any size (decorative). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={className}>
      <path
        className="fill-sage-100 stroke-sage-600"
        strokeWidth="1.5"
        d="M9 35V17.5C9 10.6 13.9 5.5 20 5.5S31 10.6 31 17.5V35"
        strokeLinecap="round"
      />
      <path
        className="fill-none stroke-clay-600"
        strokeWidth="1.6"
        strokeLinecap="round"
        d="M20 33c0-6 0-10.5 3.5-14.5M20 26c-2.6-1.2-4.4-3.4-4.8-6.4 2.9.2 4.6 2.6 4.8 6.4Zm3.5-7.5c2.7-.4 4.4-2 5-4.6-2.8.1-4.5 1.8-5 4.6Z"
      />
      <path className="stroke-sage-600" strokeWidth="1.5" strokeLinecap="round" d="M5 35h30" />
    </svg>
  );
}
