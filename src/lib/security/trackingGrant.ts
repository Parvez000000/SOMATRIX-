/**
 * A short-lived, signed proof that this browser has just shown it knows a
 * booking's reference and mobile number (guest tracking) or has just made the
 * request. It names one booking and expires; it holds no personal data.
 * Format: <bookingId>.<expiresAtSeconds>.<hmac>. Pure, so it is unit tested.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const TRACKING_GRANT_SECONDS = 30 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function sign(secret: string, body: string): string {
  return createHmac("sha256", secret).update(`tracking-grant:v1:${body}`).digest("base64url");
}

export function createTrackingGrant(
  secret: string,
  bookingId: string,
  now: Date = new Date(),
): { value: string; expiresAt: Date } {
  if (!UUID.test(bookingId)) throw new Error("Invalid booking id");
  const exp = Math.floor(now.getTime() / 1000) + TRACKING_GRANT_SECONDS;
  const body = `${bookingId}.${exp}`;
  return { value: `${body}.${sign(secret, body)}`, expiresAt: new Date(exp * 1000) };
}

/** The booking id when the grant is genuine and not expired, else null. */
export function verifyTrackingGrant(
  secret: string,
  value: string | undefined | null,
  now: Date = new Date(),
): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [bookingId, expText, mac] = parts as [string, string, string];
  if (!UUID.test(bookingId) || !/^\d{1,12}$/.test(expText)) return null;
  const expected = Buffer.from(sign(secret, `${bookingId}.${expText}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(expText) * 1000 <= now.getTime()) return null;
  return bookingId;
}
