import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { GoogleFinish } from "@/components/auth/GoogleFinish";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/PageShell";

export const metadata: Metadata = {
  title: "Signing in with Google",
  robots: { index: false },
  referrer: "no-referrer",
};

/**
 * Google's "Authorized redirect URI" (src/lib/providers/google.ts). A GET
 * that only shows a form; googleFinishAction does the work on POST.
 */
export default function GoogleReturnPage({ searchParams }: PageProps<"/login/google">) {
  return (
    <AuthShell title="Signing in with Google">
      <Suspense fallback={<Loading />}>
        <GoogleReturn searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function GoogleReturn({
  searchParams,
}: {
  searchParams: PageProps<"/login/google">["searchParams"];
}) {
  const sp = await searchParams;
  // The person pressed Cancel on Google's page, or Google refused.
  if (sp.error !== undefined) redirect("/login?google=cancelled");
  const code = typeof sp.code === "string" ? sp.code : "";
  const state = typeof sp.state === "string" ? sp.state : "";
  if (!code || !state || code.length > 2048 || state.length > 100) {
    return (
      <p className="mt-6 max-w-prose">
        This sign-in link is not complete.{" "}
        <Link className="text-[#3E5849] underline" href="/login">
          Back to sign in
        </Link>
      </p>
    );
  }
  return <GoogleFinish code={code} state={state} />;
}
