/**
 * Practitioner DTOs. Storage keys, internal notes and other practitioners'
 * data never appear here. Dates that are calendar dates are YYYY-MM-DD.
 */
import type {
  AvailabilityExceptionKind,
  CredentialType,
  PractitionerStatus,
  UserStatus,
} from "@/generated/prisma/enums";
import type { AvailabilityMatch, IneligibleReason } from "@/server/practitioners/eligibility";
import type { ExpiryState, VerifyBlocker } from "@/server/practitioners/status";

export interface CredentialDTO {
  id: string;
  type: CredentialType;
  title: string;
  issuer: string;
  number: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  expiry: ExpiryState;
  isRequired: boolean;
  verifiedAt: Date | null;
  verifiedByName: string | null;
  showToCustomers: boolean;
  documentCount: number;
}

export interface ServiceApprovalDTO {
  id: string;
  serviceId: string;
  serviceName: string;
  scopeNotes: string | null;
  approvedAt: Date;
  revokedAt: Date | null;
}

export interface WeeklyRuleDTO {
  id: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
  validFrom: string | null;
  validUntil: string | null;
}

export interface AvailabilityExceptionDTO {
  id: string;
  date: string;
  kind: AvailabilityExceptionKind;
  startMinute: number | null;
  endMinute: number | null;
}

export interface AvailabilityDTO {
  practitionerId: string;
  displayName: string;
  rules: WeeklyRuleDTO[];
  exceptions: AvailabilityExceptionDTO[];
}

export interface PractitionerRecordDTO {
  id: string;
  userId: string;
  displayName: string;
  bio: string | null;
  hasPhoto: boolean;
  displayConsentAt: Date | null;
  status: PractitionerStatus;
  accountStatus: UserStatus;
  identityVerifiedAt: Date | null;
  credentials: CredentialDTO[];
  approvals: ServiceApprovalDTO[];
  pinCodes: { pinCode: string; locality: string; isActive: boolean }[];
  availability: AvailabilityDTO;
  /** ADMIN view only: statuses an ADMIN may move to, and what blocks VERIFIED. */
  allowedTransitions: PractitionerStatus[];
  verifyBlockers: VerifyBlocker[];
}

export interface PractitionerListItemDTO {
  id: string;
  displayName: string;
  status: PractitionerStatus;
  accountStatus: UserStatus;
  identityVerified: boolean;
  services: string[];
  pinCount: number;
  credentialAlerts: number;
}

export interface CredentialAlertDTO {
  credentialId: string;
  practitionerId: string;
  practitionerName: string;
  title: string;
  type: CredentialType;
  expiresAt: string;
  expiry: ExpiryState;
  isRequired: boolean;
}

export interface EligibilityDTO {
  practitionerId: string;
  displayName: string;
  eligible: boolean;
  reasons: { code: IneligibleReason; message: string }[];
  availability: AvailabilityMatch;
}
