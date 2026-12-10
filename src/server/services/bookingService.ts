/**
 * Visit requests and tracking (CLAUDE.md "Booking flow", Part 6).
 *
 * Every entry point: rate limit -> (bot check) -> validate strictly -> act
 * through the booking repository, which re-checks coverage, service
 * visibility and the wet cupping guard inside its transaction. Client-sent
 * statuses, prices, user ids and consent flags are never trusted: unknown
 * keys are rejected by the strict schemas.
 */
import "server-only";

import { env } from "@/lib/env";
import { BotCheckFailedError, verifyBotCheck } from "@/lib/providers/botCheck";
import { verifyTrackingGrant } from "@/lib/security/trackingGrant";
import { parseReferenceCode } from "@/lib/utils/referenceCode";
import { type Actor, ForbiddenError } from "@/server/authz/actor";
import { bookingRequestSchema, changeRequestSchema } from "@/server/bookings/requestSchema";
import type { BookingCreatedDTO, TrackingBookingDTO } from "@/server/dto/booking";
import { NotFoundError, parseInput } from "@/server/errors";
import {
  customerOwnsBooking,
  findBookingIdByReferenceAndMobile,
  getTrackingForGrantHolder,
  insertBookingRequest,
  insertCustomerChangeRequest,
} from "@/server/repositories/bookings";
import { loadSettings } from "@/server/repositories/settings";
import { enforceRateLimit, rateLimitKey } from "@/server/security/rateLimit";

export interface RequestMeta {
  ipHash?: string | null;
  /** Turnstile token from the form (checked from Part 11). */
  botCheckToken?: string;
  now?: Date;
}

/**
 * Guests and signed-in customers (a customer account is never required).
 * Staff cannot use the customer form path.
 */
export async function createBookingRequest(
  actor: Actor,
  input: unknown,
  meta: RequestMeta = {},
): Promise<BookingCreatedDTO> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") throw new ForbiddenError();
  const now = meta.now ?? new Date();
  await enforceRateLimit("bookingRequest", meta.ipHash ?? null);
  if (!(await verifyBotCheck(meta.botCheckToken, meta.ipHash ?? null))) {
    throw new BotCheckFailedError();
  }
  const data = parseInput(bookingRequestSchema(now), input);
  await enforceRateLimit("bookingRequestMobile", rateLimitKey("mobile", data.contactMobile));
  const settings = await loadSettings();
  return insertBookingRequest(actor, data, { now, urgentKeywords: settings.urgentKeywords });
}

// ------------------------------------------------------------------ guest tracking

/**
 * Anyone. Rate limited by IP and by reference code. Returns the booking id
 * only when the reference and the mobile number both match; the caller then
 * issues a tracking grant. Every failure is the same null.
 */
export async function lookUpBookingForTracking(
  reference: unknown,
  mobile: unknown,
  meta: RequestMeta = {},
): Promise<string | null> {
  await enforceRateLimit("trackLookup", meta.ipHash ?? null);
  const ref = typeof reference === "string" ? reference.slice(0, 40) : "";
  await enforceRateLimit(
    "trackLookupReference",
    rateLimitKey("reference", parseReferenceCode(ref) ?? ref.toUpperCase()),
  );
  return findBookingIdByReferenceAndMobile(ref, mobile);
}

/** The booking id a tracking grant cookie names, if it is genuine and current. */
export function bookingIdFromGrant(grant: string | null | undefined, now?: Date): string | null {
  return verifyTrackingGrant(env.SESSION_SECRET, grant, now);
}

/** Anyone holding a valid tracking grant for the booking. */
export async function getTrackingWithGrant(
  grant: string | null | undefined,
): Promise<TrackingBookingDTO | null> {
  const bookingId = bookingIdFromGrant(grant);
  return bookingId ? getTrackingForGrantHolder(bookingId) : null;
}

// ------------------------------------------------------------------ change requests

/**
 * A cancellation or rescheduling request from tracking. Creates a
 * ChangeRequest only; a representative applies it (Part 7).
 * `access` is either the tracking grant (guests, or anyone who just looked
 * the booking up) or a signed-in customer's own booking id.
 */
export async function requestBookingChange(
  actor: Actor,
  access: { grant: string | null | undefined } | { bookingId: unknown },
  input: unknown,
  meta: RequestMeta = {},
): Promise<{ chargePaise: number }> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") throw new ForbiddenError();
  const now = meta.now ?? new Date();
  await enforceRateLimit("changeRequest", meta.ipHash ?? null);

  let bookingId: string | null;
  if ("grant" in access) {
    bookingId = bookingIdFromGrant(access.grant, now);
  } else {
    if (actor.kind !== "user") throw new ForbiddenError();
    bookingId =
      typeof access.bookingId === "string" && (await customerOwnsBooking(actor, access.bookingId))
        ? access.bookingId
        : null;
  }
  if (!bookingId) throw new NotFoundError();

  const data = parseInput(changeRequestSchema(now), input);
  return insertCustomerChangeRequest(actor, bookingId, data, now);
}
