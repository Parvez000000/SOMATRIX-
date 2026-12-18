import Link from "next/link";

import { LEGAL_NAV, MAIN_NAV, supportContact } from "@/components/site/nav";

import { Icon } from "./Icon";
import { Logo } from "./Logo";

export function SiteFooter() {
  const { phone, email } = supportContact();
  return (
    <footer data-print-hide className="border-t border-line bg-sand pb-44 lg:pb-24">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.3fr_1fr_1fr]">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-4 text-muted">
            Home visits by verified therapy and rehabilitation professionals in Delhi and Delhi NCR,
            subject to pin code.
          </p>
          <p className="mt-4 font-semibold">
            Not an emergency service. For urgent help, call{" "}
            <a href="tel:112" className="text-sage-700 underline">
              112
            </a>
            .
          </p>
        </div>
        <nav aria-label="Site">
          <h2 className="font-sans text-base font-bold">On this site</h2>
          <ul className="mt-2">
            {MAIN_NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex min-h-11 items-center text-sage-700 underline"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <nav aria-label="Policies">
            <h2 className="font-sans text-base font-bold">Policies</h2>
            <ul className="mt-2">
              {LEGAL_NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-11 items-center text-sage-700 underline"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {phone || email ? (
            <address className="mt-6 not-italic">
              <h2 className="font-sans text-base font-bold">Talk to us</h2>
              <ul className="mt-2">
                {phone ? (
                  <li>
                    <a
                      href={phone.href}
                      className="inline-flex min-h-11 items-center gap-2 text-sage-700 underline"
                    >
                      <Icon name="phone" />
                      {phone.display}
                    </a>
                  </li>
                ) : null}
                {email ? (
                  <li>
                    <a
                      href={email.href}
                      className="inline-flex min-h-11 items-center gap-2 text-sage-700 underline"
                    >
                      <Icon name="mail" />
                      {email.display}
                    </a>
                  </li>
                ) : null}
              </ul>
            </address>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
