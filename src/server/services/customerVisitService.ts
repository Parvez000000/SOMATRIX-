/**
 * After a visit, and privacy rights (Part 9). Every entry point: rate limit ->
 * prove the booking is the customer's (signed-in owner, or a guest's tracking
 * grant from reference AND mobile number) -> validate strictly -> act. A
 * booking that is not theirs looks exactly like one that does not exist.
 */
import "server-only";

import { type Actor, ForbiddenError, requireRole } from "@/server/authz/actor";
import { authorize } from "@/server/authz/can";
import type {
  CustomerDataExportDTO,
  FollowUpPrefillDTO,
  ReceiptDTO,
} from "@/server/dto/customerVisit";
import { NotFoundError, parseInput, ValidationError } from "@/server/errors";
import { findBookingIdByReferenceAndMobile } from "@/server/repositories/bookings";
import {
  feedbackSchema,
  getFollowUpPrefillForVerifiedBooking,
  getReceiptForVerifiedBooking,
  insertFeedbackForVerifiedBooking,
} from "@/server/repositories/customerVisits";
import {
  dataRequestSchema,
  exportCustomerData,
  insertDataRequest,
} from "@/server/repositories/privacy";
import type { RequestContext } from "@/server/requestContext";
import { enforceRateLimit, rateLimitKey } from "@/server/security/rateLimit";
import { parseReferenceCode, formatReferenceCode } from "@/lib/utils/referenceCode";
import { z } from "zod";

import { type BookingAccess, type RequestMeta, resolveBookingAccess } from "./bookingService";

/** Signed-in owner or tracking grant holder. Null (not found) for anyone else. */
export async function getReceipt(
  actor: Actor,
  access: BookingAccess,
  now: Date = new Date(),
): Promise<ReceiptDTO | null> {
  const resolved = await resolveBookingAccess(actor, access, now);
  return resolved ? getReceiptForVerifiedBooking(resolved.bookingId) : null;
}

/** Signed-in owner or tracking grant holder. Once per booking, only after Completed. */
export async function leaveFeedback(
  actor: Actor,
  access: BookingAccess,
  input: unknown,
  meta: RequestMeta = {},
): Promise<void> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") throw new ForbiddenError();
  const now = meta.now ?? new Date();
  await enforceRateLimit("feedback", meta.ipHash ?? null);
  const resolved = await resolveBookingAccess(actor, access, now);
  if (!resolved) throw new NotFoundError();
  const data = parseInput(feedbackSchema, input);
  await insertFeedbackForVerifiedBooking(actor, resolved.bookingId, data, now);
}

/**
 * The follow-up form values for a Completed booking. The address is included
 * (decrypted on the server) only for the signed-in owner; guests get the
 * service, concern, locality and pin code and type the address again.
 */
export async function getFollowUpPrefill(
  actor: Actor,
  access: BookingAccess,
  now: Date = new Date(),
): Promise<FollowUpPrefillDTO | null> {
  const resolved = await resolveBookingAccess(actor, access, now);
  if (!resolved) return null;
  return getFollowUpPrefillForVerifiedBooking(resolved.bookingId, resolved.owner, now);
}

/**
 * For /book?followUp=<id>: the signed-in owner's booking with that id, or the
 * booking a guest's tracking grant names when it is that same id.
 */
export async function getFollowUpPrefillFor(
  actor: Actor,
  followUpOf: string,
  grant: string | null | undefined,
  now: Date = new Date(),
): Promise<FollowUpPrefillDTO | null> {
  const owned = await resolveBookingAccess(actor, { bookingId: followUpOf }, now);
  if (owned) return getFollowUpPrefillForVerifiedBooking(owned.bookingId, true, now);
  const viaGrant = await resolveBookingAccess(actor, { grant }, now);
  if (!viaGrant || viaGrant.bookingId !== followUpOf) return null;
  return getFollowUpPrefillForVerifiedBooking(viaGrant.bookingId, false, now);
}

// ------------------------------------------------------------------ privacy requests

/** CUSTOMER only: a data request about their own account and its bookings. */
export async function sendAccountDataRequest(
  actor: Actor,
  input: unknown,
  meta: RequestMeta = {},
): Promise<void> {
  requireRole(actor, ["CUSTOMER"]);
  authorize(actor, "dataRequest.createOwn", { type: "user", userId: actor.userId });
  await enforceRateLimit("dataRequest", meta.ipHash ?? null);
  const data = parseInput(dataRequestSchema, input);
  await insertDataRequest(actor, { userId: actor.userId }, data, meta.now ?? new Date());
}

export const GUEST_NOT_FOUND =
  "We could not find a request with that reference and mobile number. Please check both and try again.";

export const guestIdentitySchema = z.strictObject({
  reference: z
    .string()
    .max(40)
    .regex(/^[A-Za-z0-9 \-]*$/, { error: GUEST_NOT_FOUND }),
  mobile: z
    .string()
    .max(20)
    .regex(/^[0-9 +\-]*$/, { error: GUEST_NOT_FOUND }),
});

/**
 * Anyone, from the contact page. The guest proves which booking is theirs
 * with its reference AND the mobile number used for it (same check as
 * tracking, same rate limits). Wrong code, wrong mobile and unknown request
 * all give the same answer.
 */
export async function sendGuestDataRequest(
  actor: Actor,
  input: unknown,
  meta: RequestMeta = {},
): Promise<void> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") throw new ForbiddenError();
  await enforceRateLimit("dataRequest", meta.ipHash ?? null);
  const raw = (input ?? {}) as Record<string, unknown>;
  const { reference, mobile } = parseInput(guestIdentitySchema, {
    reference: raw.reference,
    mobile: raw.mobile,
  });
  const data = parseInput(dataRequestSchema, { type: raw.type, details: raw.details });
  const code = parseReferenceCode(reference);
  await enforceRateLimit(
    "trackLookupReference",
    rateLimitKey("reference", code ?? reference.toUpperCase()),
  );
  const bookingId = await findBookingIdByReferenceAndMobile(reference, mobile);
  if (!bookingId || !code) {
    throw new ValidationError(
      new z.ZodError([
        { code: "custom", path: ["reference"], message: GUEST_NOT_FOUND, input: undefined },
      ]),
    );
  }
  await insertDataRequest(
    actor,
    { bookingId, reference: formatReferenceCode(code) },
    data,
    meta.now ?? new Date(),
  );
}

/** CUSTOMER only: their own data as JSON. */
export async function exportMyData(
  actor: Actor,
  ctx: RequestContext,
): Promise<CustomerDataExportDTO> {
  requireRole(actor, ["CUSTOMER"]);
  await enforceRateLimit("dataExport", ctx.ipHash ?? null);
  return exportCustomerData(actor, ctx);
}
