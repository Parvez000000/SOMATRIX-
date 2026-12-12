/**
 * POST /api/cron/credential-expiry
 * Authorization: Bearer <CRON_SECRET>
 *
 * Daily job: flags credentials that expire within 30 days (shown to admins)
 * and those that have expired (an expired required credential already
 * blocks assignment; see src/server/practitioners/eligibility.ts).
 * Changes state, so POST only. Answers 404 to anything unauthenticated so
 * the endpoint does not advertise itself.
 */
import "server-only";

import { NextResponse } from "next/server";

import { env } from "@/lib/env";
import { cronAuthorized } from "@/lib/security/cronAuth";
import { getRequestContext } from "@/server/auth/context";
import { runCredentialExpiryJob } from "@/server/repositories/practitioners";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const ctx = await getRequestContext();
  if (!cronAuthorized(request.headers.get("authorization"), env.CRON_SECRET)) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }
  try {
    const result = await runCredentialExpiryJob();
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (err) {
    console.error(
      `[cron credential-expiry] ${err instanceof Error ? err.name : "unknown"} request=${ctx.requestId ?? "-"}`,
    );
    return NextResponse.json(
      { error: "server", requestId: ctx.requestId },
      { status: 500, headers: NO_STORE },
    );
  }
}
