import Link from "next/link";
import type { ReactNode } from "react";

import { Logo, LogoMark } from "@/components/ui/Logo";
import { publicEnv } from "@/lib/public-env";

const POINTS = [
  "A verified physiotherapist visits you at home, in Delhi and Delhi NCR.",
  "Our team calls you to talk through your request, the fee and a suitable time. Nothing is confirmed until we confirm it.",
  "You pay the practitioner after the visit, by cash or UPI.",
];

/**
 * Branded frame for the sign-in, sign-up and password pages.
 *
 * Wide screens: a sand brand panel on the left (logo, tagline, what SOMATRIX
 * does) and the form on a paper card on the right. Phones: a short sand band
 * with the logo and tagline, then the form (so it starts near the top of the
 * screen), then the "what SOMATRIX does" panel below it.
 */
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-cream text-ink lg:grid lg:grid-cols-[minmax(22rem,5fr)_7fr] lg:grid-rows-[auto_1fr]">
      <header className="border-b border-line bg-sand px-5 py-4 sm:px-8 lg:col-start-1 lg:row-start-1 lg:border-r lg:border-b-0 lg:px-12 lg:pt-12 lg:pb-0 xl:px-16">
        <Logo tagline />
      </header>

      <main
        id="main"
        className="px-4 py-8 sm:px-8 sm:py-12 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:px-12 lg:py-16"
      >
        <div className="mx-auto w-full max-w-xl rounded-lg border border-line bg-paper px-5 py-7 sm:px-8 sm:py-9 lg:mx-0">
          <h1 className="text-3xl font-semibold">{title}</h1>
          {children}
        </div>
      </main>

      <aside
        aria-label={`About ${publicEnv.NEXT_PUBLIC_SITE_NAME}`}
        className="flex flex-col border-t border-line bg-sand px-5 py-10 sm:px-8 lg:col-start-1 lg:row-start-2 lg:border-t-0 lg:border-r lg:px-12 lg:pt-16 lg:pb-12 xl:px-16"
      >
        <div className="max-w-md">
          <LogoMark className="hidden size-28 lg:block" />
          <p className="font-serif text-2xl leading-tight font-semibold lg:mt-6 lg:text-4xl">
            Care That Comes to You.
          </p>
          <ul className="mt-6 flex flex-col gap-4 border-t border-line pt-6 lg:mt-8 lg:pt-8">
            {POINTS.map((point) => (
              <li key={point} className="flex gap-3">
                <span aria-hidden="true" className="mt-[0.8em] h-px w-5 shrink-0 bg-clay-600" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <p className="mt-8">
            You can book without an account.{" "}
            <Link className="font-semibold text-sage-700 underline" href="/book">
              Book a Home Visit
            </Link>
          </p>
        </div>

        <p className="mt-10 max-w-md text-sm text-muted lg:mt-auto lg:pt-12">
          <strong>Not an emergency service.</strong> If you or someone with you needs urgent help,
          call{" "}
          <a href="tel:112" className="font-bold text-sage-700 underline">
            112
          </a>{" "}
          now.
        </p>
      </aside>
    </div>
  );
}
