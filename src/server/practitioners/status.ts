/**
 * Practitioner status flow (Part 5). Pure, so it is unit tested.
 *
 *   APPLIED -> UNDER_REVIEW -> VERIFIED -> SUSPENDED -> UNDER_REVIEW
 *
 * Only VERIFIED practitioners can be assigned. A suspended practitioner goes
 * back through review before they can be verified again.
 */
import type { PractitionerStatus } from "@/generated/prisma/enums";

export const PRACTITIONER_STATUS_LABELS: Record<PractitionerStatus, string> = {
  APPLIED: "Applied",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  SUSPENDED: "Suspended",
};

const TRANSITIONS: Record<PractitionerStatus, readonly PractitionerStatus[]> = {
  APPLIED: ["UNDER_REVIEW"],
  UNDER_REVIEW: ["VERIFIED"],
  VERIFIED: ["SUSPENDED"],
  SUSPENDED: ["UNDER_REVIEW"],
};

export function allowedPractitionerTransitions(
  from: PractitionerStatus,
): readonly PractitionerStatus[] {
  return TRANSITIONS[from];
}

export function canTransitionPractitioner(
  from: PractitionerStatus,
  to: PractitionerStatus,
): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface VerificationFacts {
  identityVerifiedAt: Date | null;
  credentials: readonly {
    type: "IDENTITY" | "QUALIFICATION" | "REGISTRATION" | "TRAINING";
    isRequired: boolean;
    verifiedAt: Date | null;
    /** YYYY-MM-DD */
    expiresAt: string | null;
  }[];
  /** YYYY-MM-DD in Asia/Kolkata. */
  today: string;
}

export const VERIFY_BLOCKERS = {
  IDENTITY_NOT_VERIFIED: "Verify an identity credential first.",
  NO_VERIFIED_QUALIFICATION: "Verify at least one qualification first.",
  REQUIRED_CREDENTIAL_NOT_VERIFIED: "Every required credential must be verified.",
  REQUIRED_CREDENTIAL_EXPIRED: "A required credential has expired.",
} as const;

export type VerifyBlocker = keyof typeof VERIFY_BLOCKERS;

/** What still stands in the way of marking a practitioner VERIFIED. */
export function verificationBlockers(f: VerificationFacts): VerifyBlocker[] {
  const out: VerifyBlocker[] = [];
  if (!f.identityVerifiedAt) out.push("IDENTITY_NOT_VERIFIED");
  if (!f.credentials.some((c) => c.type === "QUALIFICATION" && c.verifiedAt)) {
    out.push("NO_VERIFIED_QUALIFICATION");
  }
  const required = f.credentials.filter((c) => c.isRequired);
  if (required.some((c) => !c.verifiedAt)) out.push("REQUIRED_CREDENTIAL_NOT_VERIFIED");
  if (required.some((c) => c.expiresAt !== null && c.expiresAt < f.today)) {
    out.push("REQUIRED_CREDENTIAL_EXPIRED");
  }
  return out;
}

/** Days within which an expiring credential is flagged to admins. */
export const EXPIRY_WARNING_DAYS = 30;

export type ExpiryState = "NO_EXPIRY" | "VALID" | "EXPIRING_SOON" | "EXPIRED";

/** today and expiresAt are YYYY-MM-DD; warnBy is today + EXPIRY_WARNING_DAYS. */
export function expiryState(expiresAt: string | null, today: string, warnBy: string): ExpiryState {
  if (expiresAt === null) return "NO_EXPIRY";
  if (expiresAt < today) return "EXPIRED";
  if (expiresAt <= warnBy) return "EXPIRING_SOON";
  return "VALID";
}
