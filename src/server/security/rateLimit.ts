/**
 * Rate limiting hook (Part 3). Called on login, signup, password reset,
 * verification resend, invitation acceptance, the public pin code check,
 * the contact form, the booking form, tracking lookups and change requests.
 * Part 11 replaces the body
 * with the real Redis (Upstash) implementation; call sites do not change.
 *
 * Keys must not contain personal data in clear: pass an IP hash, or use
 * `rateLimitKey()` to hash an email address.
 */
import "server-only";

import { createHmac } from "node:crypto";

import { env } from "@/lib/env";

export type RateLimitTier =
  | "login"
  | "signup"
  | "passwordReset"
  | "verificationResend"
  | "invitationAccept"
  | "mfa"
  | "coverageCheck"
  | "contactMessage"
  /** Booking form: per IP, and per mobile number (hashed). */
  | "bookingRequest"
  | "bookingRequestMobile"
  /** Moving between booking form steps (each step is checked on the server). */
  | "bookingStep"
  /** Guest tracking lookups: per IP, and per reference code. */
  | "trackLookup"
  | "trackLookupReference"
  /** Cancellation and rescheduling requests from tracking. */
  | "changeRequest"
  /** Part 9: feedback, privacy requests, receipt downloads and data exports. */
  | "feedback"
  | "dataRequest"
  | "receipt"
  | "dataExport";

export class RateLimitedError extends Error {
  readonly code = "RATE_LIMITED";
  constructor() {
    super("Too many attempts. Please wait a few minutes and try again.");
    this.name = "RateLimitedError";
  }
}

export interface RateLimitResult {
  allowed: boolean;
}

/** Hashes an identifier (for example an email address) for use as a key. */
export function rateLimitKey(kind: string, value: string): string {
  return `${kind}:${createHmac("sha256", env.SESSION_SECRET).update(value).digest("hex").slice(0, 32)}`;
}

/**
 * Checks and counts one attempt. TODO(Part 11): real sliding-window limits per
 * tier in Redis. Until then every attempt is allowed (account lockout still
 * applies to login).
 */
export async function rateLimit(_tier: RateLimitTier, _key: string): Promise<RateLimitResult> {
  return { allowed: true };
}

/** Throws RateLimitedError when the attempt is not allowed. */
export async function enforceRateLimit(tier: RateLimitTier, key: string | null): Promise<void> {
  const result = await rateLimit(tier, key ?? "unknown");
  if (!result.allowed) throw new RateLimitedError();
}
