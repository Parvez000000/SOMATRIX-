/**
 * Visit requests and tracking (CLAUDE.md "Booking flow", Part 6).
 *
 * Every entry point: rate limit -> (bot check) -> validate strictly -> act
 * through the booking repository, which re-checks coverage, service
 * visibility and the wet cupping guard inside its transaction. Client-sent
 * statuses, prices, user ids and consent flags are never trusted: unknown
 * keys are rejected by the strict schemas.
 */
import { z } from "zod";

import "server-only";

import { env } from "@/lib/env";
import { enforceBotCheck } from "@/lib/providers/botCheck";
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
import {
  activeConcernOf,
  getFollowUpPrefillForVerifiedBooking,
} from "@/server/repositories/customerVisits";
import { loadSettings } from "@/server/repositories/settings";
import { enforceRateLimit, rateLimitKey } from "@/server/security/rateLimit";

export interface RequestMeta {
  ipHash?: string | null;
  /** Part 9: the visit this request follows up, as sent by the form (checked here). */
  followUpOf?: string;
  /** Part 9: the tracking grant cookie, which can prove a guest's follow-up. */
  grant?: string | null;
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
  await enforceBotCheck(meta.botCheckToken, "booking");
  const data = parseInput(bookingRequestSchema(now), input);
  await enforceRateLimit("bookingRequestMobile", rateLimitKey("mobile", data.contactMobile));
  const settings = await loadSettings();
  const followUp = meta.followUpOf
    ? await verifiedFollowUp(actor, meta.followUpOf, meta.grant, now)
    : null;
  return insertBookingRequest(actor, data, {
    now,
    urgentKeywords: settings.urgentKeywords,
    followUpOfBookingId: followUp?.bookingId ?? null,
    followUpConcernId: followUp ? await activeConcernOf(followUp.bookingId) : null,
  });
}

/**
 * Part 9: a follow-up link is honoured only for the signed-in owner of a
 * Completed booking, or a guest whose tracking grant names that booking.
 * Anything else is ignored (the request is still sent, just not linked).
 */
async function verifiedFollowUp(
  actor: Actor,
  followUpOf: string,
  grant: string | null | undefined,
  now: Date,
): Promise<{ bookingId: string; owner: boolean } | null> {
  const owned = await resolveBookingAccess(actor, { bookingId: followUpOf }, now);
  const viaGrant = owned ? null : await resolveBookingAccess(actor, { grant }, now);
  const access = owned ?? (viaGrant?.bookingId === followUpOf ? viaGrant : null);
  if (!access) return null;
  return (await getFollowUpPrefillForVerifiedBooking(access.bookingId, false, now)) ? access : null;
}

// ------------------------------------------------------------------ guest tracking

/**
 * Anyone. Rate limited by IP and by reference code. Returns the booking id
 * only when the reference and the mobile number both match; the caller then
 * issues a tracking grant. Every failure is the same null.
 */
/** Tracking lookup form: a reference code and a mobile number, nothing else (Part 10). */
export const trackLookupSchema = z.strictObject({
  reference: z
    .string()
    .max(40)
    .regex(/^[A-Za-z0-9 \-]*$/),
  mobile: z
    .string()
    .max(20)
    .regex(/^[0-9 +\-]*$/),
});

export async function lookUpBookingForTracking(
  reference: unknown,
  mobile: unknown,
  meta: RequestMeta = {},
): Promise<string | null> {
  await enforceRateLimit("trackLookup", meta.ipHash ?? null);
  await enforceBotCheck(meta.botCheckToken, "track");
  const parsed = trackLookupSchema.safeParse({ reference, mobile });
  // Malformed input is answered like a wrong code: the same generic "not found".
  if (!parsed.success) return null;
  const ref = parsed.data.reference;
  await enforceRateLimit(
    "trackLookupReference",
    rateLimitKey("reference", parseReferenceCode(ref) ?? ref.toUpperCase()),
  );
  return findBookingIdByReferenceAndMobile(ref, parsed.data.mobile);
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
  access: BookingAccess,
  input: unknown,
  meta: RequestMeta = {},
): Promise<{ chargePaise: number }> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") throw new ForbiddenError();
  const now = meta.now ?? new Date();
  const resolved = await resolveBookingAccess(actor, access, now);
  if (!resolved) throw new NotFoundError();
  // Per booking (its reference code), counted before anything is checked or saved.
  await enforceRateLimit("changeRequest", rateLimitKey("booking", resolved.bookingId));
  const data = parseInput(changeRequestSchema(now), input);
  return insertCustomerChangeRequest(actor, resolved.bookingId, data, now);
}

// ------------------------------------------------------------------ who may act on a booking

/**
 * How a customer proves a booking is theirs: the tracking grant (guests, or
 * anyone who just looked the booking up with its reference and mobile
 * number) or, for a signed-in customer, the id of a booking on their account.
 */
export type BookingAccess = { grant: string | null | undefined } | { bookingId: unknown };

/**
 * The booking the access names, or null. `owner` is true only for a signed-in
 * customer whose verified account the booking belongs to. Staff never pass.
 */
export async function resolveBookingAccess(
  actor: Actor,
  access: BookingAccess,
  now: Date = new Date(),
): Promise<{ bookingId: string; owner: boolean } | null> {
  if (actor.kind === "user" && actor.role !== "CUSTOMER") return null;
  if ("grant" in access) {
    const bookingId = bookingIdFromGrant(access.grant, now);
    return bookingId ? { bookingId, owner: false } : null;
  }
  if (actor.kind !== "user") return null;
  if (typeof access.bookingId !== "string") return null;
  return (await customerOwnsBooking(actor, access.bookingId))
    ? { bookingId: access.bookingId, owner: true }
    : null;
}
