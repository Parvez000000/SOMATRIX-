/**
 * Part 9 DTOs: receipts, follow-up prefill, feedback (ADMIN view) and the
 * customer's data export. None carries ciphertext, token hashes or keys.
 */
import type {
  AgeBand,
  BookingFor,
  BookingStatus,
  ChargeStatus,
  ChargeType,
  CredentialType,
  DataRequestStatus,
  DataRequestType,
  PaymentMethod,
  TimeSlot,
} from "@/generated/prisma/enums";

/** A completed visit's payment receipt. Only for SERVICE_PROVIDED visits with a recorded payment. */
export interface ReceiptDTO {
  bookingId: string;
  /** SOM-XXXXX-XXXXX */
  reference: string;
  /** When the visit was completed. */
  visitDate: Date;
  serviceName: string;
  practitioner: {
    displayName: string;
    /** Verified credentials marked to be shown to customers, exactly as verified. */
    credentials: { type: CredentialType; title: string; issuer: string; number: string | null }[];
  };
  amountPaise: number;
  paymentMethod: PaymentMethod;
  collectedAt: Date;
}

/** What the booking form is filled in with for a follow-up request. */
export interface FollowUpPrefillDTO {
  followUpOfBookingId: string;
  /** SOM-XXXXX-XXXXX of the earlier visit. */
  followUpReference: string;
  /** "service:<id>" or "concern:<id>" when still offered, else null. */
  need: string | null;
  locality: string;
  pinCode: string;
  /** Only for the signed-in owner, decrypted on the server; null for guests or when erased. */
  addressLine: string | null;
  landmark: string | null;
  accessInstructions: string | null;
}

export interface FeedbackAdminDTO {
  bookingId: string;
  reference: string;
  rating: number;
  comment: string | null;
  serviceName: string | null;
  practitionerName: string | null;
  createdAt: Date;
}

/** Everything SOMATRIX holds about a signed-in customer, returned to them as JSON. */
export interface CustomerDataExportDTO {
  exportedAt: string;
  account: {
    email: string;
    name: string;
    mobile: string | null;
    emailVerifiedAt: string | null;
    createdAt: string;
    /** Outside sign-in accounts linked to this one (for example Google). */
    linkedSignIns: { provider: string; linkedAt: string }[];
  };
  consents: {
    type: string;
    policyVersion: string;
    acceptedAt: string;
    withdrawnAt: string | null;
  }[];
  bookings: {
    reference: string;
    status: BookingStatus;
    createdAt: string;
    contactName: string;
    contactMobile: string | null;
    bookingFor: BookingFor;
    patientName: string | null;
    patientAgeBand: AgeBand;
    service: string | null;
    concern: string | null;
    concernText: string | null;
    existingCondition: string | null;
    accessibilityNeeds: string | null;
    address: string | null;
    landmark: string | null;
    accessInstructions: string | null;
    locality: string;
    pinCode: string;
    preferredDate: string;
    preferredTimeSlot: TimeSlot;
    arrivalWindowStart: string | null;
    arrivalWindowEnd: string | null;
    quotedFeePaise: number | null;
    practitionerName: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    payment: {
      amountPaise: number;
      method: PaymentMethod | null;
      collectedAt: string | null;
    } | null;
    charges: { type: ChargeType; amountPaise: number; status: ChargeStatus; createdAt: string }[];
    feedback: { rating: number; comment: string | null; createdAt: string } | null;
    followUpOf: string | null;
    detailsErased: boolean;
  }[];
  dataRequests: { type: DataRequestType; status: DataRequestStatus; createdAt: string }[];
}
