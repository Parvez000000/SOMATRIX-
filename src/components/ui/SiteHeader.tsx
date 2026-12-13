import { AccountLink } from "@/components/site/AccountLink";
import { BOOK_HREF, BOOK_LABEL, MAIN_NAV } from "@/components/site/nav";

import { ButtonLink } from "./Button";
import { Logo } from "./Logo";
import { MobileMenu, NavLink } from "./SiteNav";

export function SiteHeader() {
  return (
    <header data-print-hide className="relative border-b border-line bg-cream">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8 lg:py-4">
        <Logo tagline />
        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {MAIN_NAV.map((item) => (
              <li key={item.href}>
                <NavLink href={item.href}>{item.label}</NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          <AccountLink />
          <ButtonLink href={BOOK_HREF}>{BOOK_LABEL}</ButtonLink>
        </div>
        <MobileMenu items={MAIN_NAV} extra={<AccountLink mobile />} />
      </div>
    </header>
  );
}
