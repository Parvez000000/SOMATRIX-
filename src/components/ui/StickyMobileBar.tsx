import { BOOK_HREF, BOOK_LABEL, supportContact } from "@/components/site/nav";

import { ButtonLink } from "./Button";

/** Phones and tablets: the main action and a call link, always in reach. */
export function StickyMobileBar() {
  const { phone } = supportContact();
  return (
    <aside
      data-print-hide
      aria-label="Book or call"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper px-4 py-3 lg:hidden"
    >
      <div className="mx-auto flex max-w-xl items-center gap-3">
        <ButtonLink href={BOOK_HREF} className="flex-1">
          {BOOK_LABEL}
        </ButtonLink>
        {phone ? (
          <ButtonLink
            href={phone.href}
            variant="secondary"
            icon="phone"
            className="px-4"
            aria-label={`Call ${phone.display}`}
          >
            Call
          </ButtonLink>
        ) : (
          <ButtonLink href="/contact" variant="secondary" className="px-4">
            Contact
          </ButtonLink>
        )}
      </div>
    </aside>
  );
}
