import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";

import { ErrorView } from "@/components/site/ErrorView";
import { ButtonLink } from "@/components/ui/Button";
import { SiteFooter } from "@/components/ui/SiteFooter";
import { SiteHeader } from "@/components/ui/SiteHeader";
import { REQUEST_ID_HEADER } from "@/server/auth/gate";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function RequestId() {
  const id = (await headers()).get(REQUEST_ID_HEADER);
  return id && UUID.test(id) ? <p>Reference: {id}</p> : null;
}

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="focus:outline-none">
        <ErrorView
          title="We could not find that page"
          actions={
            <>
              <ButtonLink href="/">Go to the home page</ButtonLink>
              <ButtonLink href="/contact" variant="quiet">
                Contact us
              </ButtonLink>
            </>
          }
          reference={
            <Suspense fallback={null}>
              <RequestId />
            </Suspense>
          }
        >
          <p>The link may be old, or the address may have a small mistake in it.</p>
        </ErrorView>
      </main>
      <SiteFooter />
    </>
  );
}
