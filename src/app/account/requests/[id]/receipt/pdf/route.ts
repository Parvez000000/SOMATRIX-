/**
 * GET /account/requests/<id>/receipt/pdf: the receipt PDF for one of the
 * signed-in customer's own bookings (verified email). Not found for anyone
 * else's booking. Reads only.
 */
import { getRequestContext } from "@/server/auth/context";
import { getActor } from "@/server/auth/session";
import { receiptNotFoundResponse, receiptPdfResponse } from "@/server/receipts/pdfResponse";
import { RateLimitedError, rateLimitedResponse } from "@/server/http/responses";
import { enforceRateLimit } from "@/server/security/rateLimit";
import { getReceipt } from "@/server/services/customerVisitService";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/account/requests/[id]/receipt/pdf">,
) {
  const ctx = await getRequestContext();
  try {
    const actor = await getActor();
    if (actor.kind !== "user" || actor.role !== "CUSTOMER") return receiptNotFoundResponse();
    await enforceRateLimit("receipt", ctx.ipHash);
    const { id } = await params;
    const receipt = await getReceipt(actor, { bookingId: id });
    return receipt ? receiptPdfResponse(receipt) : receiptNotFoundResponse();
  } catch (err) {
    if (err instanceof RateLimitedError) return rateLimitedResponse(err, ctx);
    console.error(
      `[receipt pdf] ${err instanceof Error ? err.name : "unknown"} request=${ctx.requestId ?? "-"}`,
    );
    return receiptNotFoundResponse();
  }
}
