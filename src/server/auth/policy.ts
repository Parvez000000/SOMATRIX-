/**
 * Authentication policy constants and pure rules (Part 3). These are security
 * settings, so they live in code, not in the admin-editable settings table.
 */
import type { Role } from "@/generated/prisma/enums";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Idle and absolute session timeouts: shorter for staff, shortest for ADMIN. */
export const SESSION_TIMEOUTS: Record<Role, { idleMs: number; absoluteMs: number }> = {
  CUSTOMER: { idleMs: 7 * DAY, absoluteMs: 30 * DAY },
  PRACTITIONER: { idleMs: 2 * HOUR, absoluteMs: 12 * HOUR },
  REPRESENTATIVE: { idleMs: 30 * MINUTE, absoluteMs: 12 * HOUR },
  ADMIN: { idleMs: 15 * MINUTE, absoluteMs: 8 * HOUR },
};

/** A session's idle expiry is pushed forward at most this often (fewer writes). */
export const SESSION_TOUCH_INTERVAL_MS = MINUTE;

/** How long a half-finished login (password done, 2FA pending) may last. */
export const PENDING_MFA_SESSION_MS = 10 * MINUTE;

/** Roles that must enrol and pass two-factor authentication. */
export const MFA_REQUIRED_ROLES: readonly Role[] = ["ADMIN", "REPRESENTATIVE"];
/** Roles that may enrol two-factor authentication. */
export const MFA_ALLOWED_ROLES: readonly Role[] = ["ADMIN", "REPRESENTATIVE", "PRACTITIONER"];

/** A sensitive admin action needs a TOTP code entered with the action itself. */
export const FRESH_TOTP_REQUIRED = true;

export const TOKEN_TTL_MS = {
  emailVerification: 24 * HOUR,
  invitation: 48 * HOUR,
  passwordReset: 30 * MINUTE,
} as const;

/** Failures allowed before the first lockout. */
export const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_BASE_MS = MINUTE;
const LOCKOUT_MAX_MS = HOUR;

/**
 * Progressive lockout. Given the failure count AFTER the latest failure,
 * returns how long the account is locked (0 = not locked). 5 failures lock for
 * 1 minute, and each further failure doubles it, up to 1 hour.
 */
export function lockoutDurationMs(failedCount: number): number {
  if (failedCount < LOCKOUT_THRESHOLD) return 0;
  const exponent = Math.min(failedCount - LOCKOUT_THRESHOLD, 20);
  return Math.min(LOCKOUT_BASE_MS * 2 ** exponent, LOCKOUT_MAX_MS);
}

export function sessionExpiries(role: Role, now: Date): { expiresAt: Date; idleExpiresAt: Date } {
  const t = SESSION_TIMEOUTS[role];
  const expiresAt = new Date(now.getTime() + t.absoluteMs);
  const idle = new Date(now.getTime() + t.idleMs);
  return { expiresAt, idleExpiresAt: idle < expiresAt ? idle : expiresAt };
}

/** The idle expiry after use at `now`, never past the absolute expiry. */
export function touchedIdleExpiry(role: Role, now: Date, expiresAt: Date): Date {
  const idle = new Date(now.getTime() + SESSION_TIMEOUTS[role].idleMs);
  return idle < expiresAt ? idle : expiresAt;
}

export type SessionStage =
  /** Fully signed in. */
  | "ACTIVE"
  /** Password accepted; a TOTP or recovery code is still needed. */
  | "MFA_CHALLENGE"
  /** Password accepted; this role must set up 2FA before anything else. */
  | "MFA_ENROLMENT";

/** What a session may do, from the user's role and 2FA state. Pure. */
export function sessionStage(opts: {
  role: Role;
  totpEnabled: boolean;
  mfaPassed: boolean;
}): SessionStage {
  if (opts.totpEnabled) return opts.mfaPassed ? "ACTIVE" : "MFA_CHALLENGE";
  if (MFA_REQUIRED_ROLES.includes(opts.role)) return "MFA_ENROLMENT";
  return "ACTIVE";
}
