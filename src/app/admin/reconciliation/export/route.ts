/**
 * GET /admin/reconciliation/export?from=YYYY-MM-DD&to=YYYY-MM-DD
 * ADMIN only. The reconciliation list as CSV. It changes no data; it writes
 * an audit entry (like the Part 5 file views). Formula cells are neutralised.
 */
import { getRequestContext } from "@/server/auth/context";
import { getActor } from "@/server/auth/session";
import { can, SYSTEM } from "@/server/authz/can";
import { ValidationError } from "@/server/errors";
import { serverErrorResponse } from "@/server/http/responses";
import { exportCompletedVisitsCsv } from "@/server/repositories/adminData";

const NOT_FOUND = () =>
  new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });

export async function GET(request: Request): Promise<Response> {
  const actor = await getActor();
  if (!can(actor, "reconciliation.read", SYSTEM)) return NOT_FOUND();
  const url = new URL(request.url);
  const range = {
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
  };
  const ctx = await getRequestContext();
  let result: { filename: string; csv: string };
  try {
    result = await exportCompletedVisitsCsv(actor, range, ctx);
  } catch (err) {
    if (err instanceof ValidationError) {
      return new Response(JSON.stringify({ error: "invalid" }), {
        status: 400,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    console.error(
      `[reconciliation export] ${err instanceof Error ? err.name : "unknown"} request=${ctx.requestId ?? "-"}`,
    );
    return serverErrorResponse(ctx);
  }
  const { filename, csv } = result;
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
