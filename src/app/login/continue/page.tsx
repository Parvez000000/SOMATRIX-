import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { homePathFor } from "@/server/auth/gate";
import { requireActiveSession } from "@/server/auth/session";

/** After saving recovery codes: go to the signed-in home for the role. */
export default function ContinuePage() {
  return (
    <Suspense fallback={<Loading />}>
      <Go />
    </Suspense>
  );
}

async function Go(): Promise<null> {
  const session = await requireActiveSession();
  redirect(homePathFor(session.role));
}
