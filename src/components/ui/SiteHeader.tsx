import { AccountLink } from "@/components/site/AccountLink";
import { BOOK_HREF, BOOK_LABEL, MAIN_NAV } from "@/components/site/nav";

import { ButtonLink } from "./Button";
import { Logo } from "./Logo";
import { MobileMenu, NavLink } from "./SiteNav";

/**
 * The full navigation needs about 1,000 px, so it shows from the xl
 * breakpoint (1280 px). Below that, small laptops (1024 px and up) get the
 * booking button plus a Menu button; phones and tablets get the Menu
 * button only (the sticky bottom bar carries the booking button there). Every label is
 * kept on one line with whitespace-nowrap.
 */
export function SiteHeader() {
  return (
    <header data-print-hide className="relative border-b border-line bg-cream">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8 xl:py-4">
        <Logo tagline />
        <div className="flex items-center gap-3">
          <nav aria-label="Main" className="hidden xl:block">
            <ul className="flex items-center gap-0.5">
              {MAIN_NAV.map((item) => (
                <li key={item.href}>
                  <NavLink href={item.href}>{item.label}</NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="hidden xl:block">
            <AccountLink />
          </div>
          <div className="hidden lg:block">
            <ButtonLink href={BOOK_HREF} className="whitespace-nowrap">
              {BOOK_LABEL}
            </ButtonLink>
          </div>
          <MobileMenu items={MAIN_NAV} extra={<AccountLink mobile />} />
        </div>
      </div>
    </header>
  );
}
