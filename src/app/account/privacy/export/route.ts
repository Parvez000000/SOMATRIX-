/**
 * GET /account/privacy/export: the signed-in customer's own data as a JSON
 * download. Only their account and bookings linked to it. no-store. The read
 * is audit-logged; nothing else changes.
 */
import { NextResponse } from "next/server";

import { getRequestContext } from "@/server/auth/context";
import { getActor } from "@/server/auth/session";
import { RateLimitedError, rateLimitedResponse } from "@/server/http/responses";
import { exportMyData } from "@/server/services/customerVisitService";

const COMMON = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export async function GET() {
  const ctx = await getRequestContext();
  const actor = await getActor();
  if (actor.kind !== "user" || actor.role !== "CUSTOMER") {
    return new NextResponse("Not found", { status: 404, headers: COMMON });
  }
  try {
    const data = await exportMyData(actor, ctx);
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        ...COMMON,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="somatrix-my-data-${data.exportedAt.slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    if (err instanceof RateLimitedError) return rateLimitedResponse(err, ctx);
    console.error(
      `[data export] ${err instanceof Error ? err.name : "unknown"} request=${ctx.requestId ?? "-"}`,
    );
    return NextResponse.json(
      { error: "server", requestId: ctx.requestId },
      { status: 500, headers: COMMON },
    );
  }
}
