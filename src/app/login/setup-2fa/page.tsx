import type { Metadata } from "next";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { Suspense } from "react";

import { logoutAction } from "@/app/_actions/auth";
import { Loading, PageShell } from "@/components/PageShell";
import { homePathFor } from "@/server/auth/gate";
import { MFA_ALLOWED_ROLES } from "@/server/auth/policy";
import { getSession } from "@/server/auth/session";
import { getOrCreatePendingEnrolment } from "@/server/repositories/mfa";

import { EnrolmentPanel } from "./EnrolmentPanel";

export const metadata: Metadata = {
  title: "Set up two-step verification",
  robots: { index: false },
};

export default function SetupMfaPage() {
  return (
    <PageShell title="Set up two-step verification">
      <Suspense fallback={<Loading />}>
        <Setup />
      </Suspense>
    </PageShell>
  );
}

async function Setup() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.stage === "MFA_CHALLENGE") redirect("/login/2fa");
  if (!MFA_ALLOWED_ROLES.includes(session.role)) redirect(homePathFor(session.role));
  // Same tree shape in both branches, so the panel keeps its state (the
  // one-time recovery codes) when the page refreshes after enrolment.
  if (session.totpEnabled) {
    return (
      <>
        <EnrolmentPanel done />
        {null}
      </>
    );
  }
  const enrolment = await getOrCreatePendingEnrolment(session);
  if (!enrolment) redirect(homePathFor(session.role));
  // Rendered on the server as an SVG: the secret never goes to a third party.
  // Shown as an image (data URL), never as inline markup: an SVG in an <img>
  // cannot run scripts, so no dangerouslySetInnerHTML is needed (Part 10).
  const svg = await QRCode.toString(enrolment.uri, { type: "svg", margin: 1, width: 220 });
  const qrSvg = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
  const required = session.stage === "MFA_ENROLMENT";
  return (
    <>
      <EnrolmentPanel
        done={false}
        qrDataUrl={qrSvg}
        secret={enrolment.secret}
        required={required}
      />
      {required ? (
        <form action={logoutAction} className="mt-6">
          <button type="submit" className="min-h-11 text-[#3E5849] underline">
            Cancel and sign out
          </button>
        </form>
      ) : null}
    </>
  );
}
