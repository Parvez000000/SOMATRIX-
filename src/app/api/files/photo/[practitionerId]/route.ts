/**
 * GET /api/files/photo/:practitionerId
 * A practitioner's profile photo. ADMIN, or the practitioner themselves
 * (showing photos to customers comes with the booking pages). The view is
 * audit-logged, then a link that expires in minutes is issued.
 */
import { getRequestContext } from "@/server/auth/context";
import { getActor } from "@/server/auth/session";
import { openPractitionerPhoto } from "@/server/repositories/practitioners";
import { notFoundResponse, objectResponse } from "@/server/storage/respond";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ practitionerId: string }> },
) {
  const ctx = await getRequestContext();
  try {
    const actor = await getActor();
    const { practitionerId } = await params;
    return objectResponse(await openPractitionerPhoto(actor, practitionerId, ctx));
  } catch (err) {
    const name = err instanceof Error ? err.name : "unknown";
    if (name !== "NotFoundError" && name !== "ForbiddenError") {
      console.error(`[files photo] ${name} request=${ctx.requestId ?? "-"}`);
    }
    return notFoundResponse();
  }
}
