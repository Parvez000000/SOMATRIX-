import "server-only";

import { Suspense } from "react";

import { MobileNavLink, NavLink } from "@/components/ui/SiteNav";
import { accountLinkFor } from "@/server/auth/gate";
import { getSession } from "@/server/auth/session";

function View({ href, label, mobile }: { href: string; label: string; mobile: boolean }) {
  return mobile ? (
    <MobileNavLink href={href}>{label}</MobileNavLink>
  ) : (
    <NavLink href={href}>{label}</NavLink>
  );
}

async function Resolved({ mobile }: { mobile: boolean }) {
  let session: Awaited<ReturnType<typeof getSession>> = null;
  try {
    session = await getSession();
  } catch {
    // The header must never break a public page: fall back to "Sign in".
  }
  return <View {...accountLinkFor(session)} mobile={mobile} />;
}

/**
 * Header link: "Sign in" for visitors, "Your account" for signed-in
 * customers, "Staff area" for staff. Shows "Sign in" while checking.
 */
export function AccountLink({ mobile = false }: { mobile?: boolean }) {
  return (
    <Suspense fallback={<View {...accountLinkFor(null)} mobile={mobile} />}>
      <Resolved mobile={mobile} />
    </Suspense>
  );
}
