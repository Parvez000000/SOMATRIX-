/**
 * Every rate limit in one place (Part 11). Sliding windows: a tier allows at
 * most `limit` attempts in any `windowMs` period, counted per key (an IP
 * hash, or a hashed email address, mobile number or reference code, as the
 * comment on each tier says). Change a number here and nowhere else.
 *
 * Pure data, so tests and docs/API_INVENTORY.md can read it.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface RateLimitRule {
  limit: number;
  windowMs: number;
  /** What the key is. Documentation only. */
  per: string;
}

export const RATE_LIMITS = {
  /** Sign in: per IP + email together. Account lockout (docs/AUTH.md) also applies. */
  login: { limit: 5, windowMs: 15 * MINUTE, per: "IP + email" },
  /**
   * Failed sign-ins per IP. Not a block: from `LOGIN_BOT_CHECK_AFTER` failures on,
   * the sign-in form asks for the Turnstile check.
   */
  loginFailure: { limit: 1000, windowMs: 15 * MINUTE, per: "IP" },
  /** Second step of staff sign-in (2FA codes, enrolment, recovery codes). */
  mfa: { limit: 10, windowMs: 15 * MINUTE, per: "IP" },
  /**
   * Part 14 (finding F-02): signed-in password change, per account. Stops someone
   * holding a stolen session from guessing the current password without limit.
   */
  passwordChange: { limit: 5, windowMs: 15 * MINUTE, per: "account" },
  signup: { limit: 5, windowMs: HOUR, per: "IP" },
  /** Coming back from Google (Sign in with Google, customers only). */
  googleSignIn: { limit: 20, windowMs: 15 * MINUTE, per: "IP" },
  passwordReset: { limit: 3, windowMs: HOUR, per: "email" },
  /** A looser IP limit beside the per-email one, so one IP cannot spray many addresses. */
  passwordResetIp: { limit: 20, windowMs: HOUR, per: "IP" },
  verificationResend: { limit: 3, windowMs: HOUR, per: "email" },
  verificationResendIp: { limit: 20, windowMs: HOUR, per: "IP" },
  invitationAccept: { limit: 10, windowMs: HOUR, per: "IP" },
  coverageCheck: { limit: 30, windowMs: MINUTE, per: "IP" },
  contactMessage: { limit: 5, windowMs: HOUR, per: "IP" },
  bookingRequest: { limit: 5, windowMs: HOUR, per: "IP" },
  bookingRequestMobile: { limit: 3, windowMs: DAY, per: "mobile number" },
  /** Moving between booking form steps (each step is checked on the server). */
  bookingStep: { limit: 60, windowMs: HOUR, per: "IP" },
  trackLookup: { limit: 10, windowMs: 15 * MINUTE, per: "IP" },
  trackLookupReference: { limit: 5, windowMs: 15 * MINUTE, per: "reference code" },
  /** Cancellation and rescheduling requests (guest tracking and account pages). */
  changeRequest: { limit: 5, windowMs: HOUR, per: "reference code" },
  feedback: { limit: 5, windowMs: HOUR, per: "IP" },
  dataRequest: { limit: 5, windowMs: HOUR, per: "IP" },
  receipt: { limit: 30, windowMs: HOUR, per: "IP" },
  dataExport: { limit: 5, windowMs: HOUR, per: "IP" },
  /** Every /api/* request, checked in src/proxy.ts before the route runs. */
  api: { limit: 100, windowMs: MINUTE, per: "IP" },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitTier = keyof typeof RATE_LIMITS;

/** Failed sign-ins from one IP (in the loginFailure window) before Turnstile is required. */
export const LOGIN_BOT_CHECK_AFTER = 3;
