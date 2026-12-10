/**
 * The tracking grant cookie (see src/lib/security/trackingGrant.ts). Set after
 * a guest proves the reference and mobile number, or right after a request is
 * sent, so the "Request received" page and /track can show that one booking
 * for 30 minutes without the reference or mobile number ever being in a URL.
 */
import "server-only";

import { cookies } from "next/headers";

import { env } from "@/lib/env";
import { createTrackingGrant } from "@/lib/security/trackingGrant";

export const TRACKING_COOKIE_NAME = "__Host-somatrix_track";

export async function setTrackingGrantCookie(bookingId: string): Promise<void> {
  const { value, expiresAt } = createTrackingGrant(env.SESSION_SECRET, bookingId);
  (await cookies()).set(TRACKING_COOKIE_NAME, value, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
  });
}

export async function readTrackingGrantCookie(): Promise<string | null> {
  return (await cookies()).get(TRACKING_COOKIE_NAME)?.value ?? null;
}

export async function clearTrackingGrantCookie(): Promise<void> {
  (await cookies()).set(TRACKING_COOKIE_NAME, "", {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}
