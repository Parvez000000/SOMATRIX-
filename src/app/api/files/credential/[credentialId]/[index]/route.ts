/**
 * GET /api/files/credential/:credentialId/:index
 * A practitioner credential document. ADMIN, or the practitioner who owns
 * it. Authenticate -> authorize -> write the view to the audit log -> a link
 * that expires in minutes. Anyone else gets 404.
 *
 * GET changes no data: the audit entry is the record of the view that the
 * security rules require.
 */
import { getRequestContext } from "@/server/auth/context";
import { getActor } from "@/server/auth/session";
import { openCredentialDocument } from "@/server/repositories/practitioners";
import { notFoundResponse, objectResponse } from "@/server/storage/respond";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ credentialId: string; index: string }> },
) {
  const ctx = await getRequestContext();
  try {
    const actor = await getActor();
    const { credentialId, index } = await params;
    return objectResponse(await openCredentialDocument(actor, credentialId, index, ctx));
  } catch (err) {
    const name = err instanceof Error ? err.name : "unknown";
    if (name !== "NotFoundError" && name !== "ForbiddenError") {
      console.error(`[files credential] ${name} request=${ctx.requestId ?? "-"}`);
    }
    return notFoundResponse();
  }
}
