import Link from "next/link";
import type { ReactNode } from "react";

import { logoutAction } from "@/app/_actions/auth";
import { supportContact } from "@/components/site/nav";
import { LogoMark } from "@/components/ui/Logo";
import { SiteFooter } from "@/components/ui/SiteFooter";
import { SiteHeader } from "@/components/ui/SiteHeader";
import { StickyMobileBar } from "@/components/ui/StickyMobileBar";
import { WhatsAppButton } from "@/components/ui/WhatsAppButton";

import { AccountNav } from "./AccountNav";

/**
 * The frame for a signed-in customer's pages (/account, its request and
 * privacy pages, and /security for customers): the public site header and
 * footer, a sand band with who is signed in, the page title and the account
 * links, then the page content beside a short "Need help?" note. Showing a
 * link is not access: every page checks the role on the server.
 */
export function CustomerFrame({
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
  const { phone } = supportContact();
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="text-ink focus:outline-none">
        <div className="border-b border-line bg-sand">
          <div className="mx-auto flex w-full max-w-6xl items-start justify-between gap-8 px-5 pt-8 pb-6 sm:px-8 lg:pt-12">
            <div className="min-w-0">
              <div
                data-print-hide
                className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted"
              >
                <p>
                  Signed in as <strong className="font-semibold text-ink">{name}</strong>
                </p>
                <form action={logoutAction}>
                  <button type="submit" className="min-h-11 font-semibold text-sage-700 underline">
                    Sign out
                  </button>
                </form>
              </div>
              <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{title}</h1>
              {intro ? <div className="mt-3 max-w-prose text-muted">{intro}</div> : null}
              <div className="mt-6">
                <AccountNav />
              </div>
            </div>
            <LogoMark className="hidden size-28 shrink-0 lg:block" />
          </div>
        </div>

        <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 pt-8 pb-16 sm:px-8 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-14 lg:pt-10">
          <div className="min-w-0 max-w-3xl">{children}</div>
          <aside
            data-print-hide
            aria-label="Help with your account"
            className="h-fit rounded-lg border border-line bg-paper px-5 py-6"
          >
            <h2 className="font-serif text-xl font-semibold">Need help?</h2>
            <p className="mt-2">
              Our team can help with a request, a change of time or a question about fees.
            </p>
            <p className="mt-3">
              {phone ? (
                <>
                  Call{" "}
                  <a href={phone.href} className="font-semibold text-sage-700 underline">
                    {phone.display}
                  </a>{" "}
                  or{" "}
                </>
              ) : null}
              <Link href="/contact" className="font-semibold text-sage-700 underline">
                {phone ? "write to us" : "Contact us"}
              </Link>
              .
            </p>
            <p className="mt-5 border-t border-line pt-5 text-sm text-muted">
              <strong>Not an emergency service.</strong> For urgent help, call{" "}
              <a href="tel:112" className="font-bold text-sage-700 underline">
                112
              </a>
              .
            </p>
          </aside>
        </div>
      </main>
      <SiteFooter />
      <StickyMobileBar />
      <WhatsAppButton />
    </>
  );
}
