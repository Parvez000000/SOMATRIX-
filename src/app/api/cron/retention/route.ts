/**
 * POST /api/cron/retention
 * Authorization: Bearer <CRON_SECRET>
 *
 * Daily job (Part 9). Does nothing unless the retentionDaysSensitive setting
 * is set (NEEDS LEGAL REVIEW; unset by default). When set, erases the
 * encrypted sensitive fields of bookings completed or cancelled more than that
 * many days ago. Also deletes old rows of the Postgres rate-limit log
 * (Part 11). Changes state, so POST only. Answers 404 to anything
 * unauthenticated so the endpoint does not advertise itself.
 */
import "server-only";

import { NextResponse } from "next/server";

import { env } from "@/lib/env";
import { cronAuthorized } from "@/lib/security/cronAuth";
import { getRequestContext } from "@/server/auth/context";
import { runRetentionJob } from "@/server/repositories/privacy";
import { purgeRateLimitHits } from "@/server/repositories/rateLimitStore";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const ctx = await getRequestContext();
  if (!cronAuthorized(request.headers.get("authorization"), env.CRON_SECRET)) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }
  try {
    const result = await runRetentionJob();
    // Part 11: the Postgres rate-limit log only needs the longest window (a day).
    const rateLimitRowsDeleted = await purgeRateLimitHits(2 * 24 * 60 * 60 * 1000);
    return NextResponse.json({ ok: true, ...result, rateLimitRowsDeleted }, { headers: NO_STORE });
  } catch (err) {
    console.error(
      `[cron retention] ${err instanceof Error ? err.name : "unknown"} request=${ctx.requestId ?? "-"}`,
    );
    return NextResponse.json(
      { error: "server", requestId: ctx.requestId },
      { status: 500, headers: NO_STORE },
    );
  }
}
