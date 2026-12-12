/**
 * GET /track/receipt/pdf: the receipt PDF for the booking named by the
 * guest's tracking grant cookie (set only after the reference AND mobile
 * number matched). Not found for anything else. Reads only.
 */
import { getRequestContext } from "@/server/auth/context";
import { getActor } from "@/server/auth/session";
import { readTrackingGrantCookie } from "@/server/auth/trackingCookie";
import { receiptNotFoundResponse, receiptPdfResponse } from "@/server/receipts/pdfResponse";
import { RateLimitedError, rateLimitedResponse } from "@/server/http/responses";
import { enforceRateLimit } from "@/server/security/rateLimit";
import { getReceipt } from "@/server/services/customerVisitService";

export async function GET() {
  const ctx = await getRequestContext();
  try {
    await enforceRateLimit("receipt", ctx.ipHash);
    const receipt = await getReceipt(await getActor(), { grant: await readTrackingGrantCookie() });
    return receipt ? receiptPdfResponse(receipt) : receiptNotFoundResponse();
  } catch (err) {
    if (err instanceof RateLimitedError) return rateLimitedResponse(err, ctx);
    console.error(
      `[receipt pdf] ${err instanceof Error ? err.name : "unknown"} request=${ctx.requestId ?? "-"}`,
    );
    return receiptNotFoundResponse();
  }
}
