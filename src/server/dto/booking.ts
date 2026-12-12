/**
 * Booking DTOs. Each audience gets its own shape. None of them carries
 * ciphertext, token hashes, document keys or internal notes.
 */
import type {
  AgeBand,
  BookingFor,
  BookingStatus,
  CancelReason,
  ChangeRequestType,
  ChargeType,
  CredentialType,
  TimeSlot,
} from "@/generated/prisma/enums";

export interface BookingCreatedDTO {
  bookingId: string;
  /** Formatted SOM-XXXXX-XXXXX */
  reference: string;
  status: BookingStatus;
}

export interface PractitionerPublicDTO {
  displayName: string;
  /** Only credentials marked showToCustomers and verified, titles exactly as verified. */
  credentials: { type: CredentialType; title: string; issuer: string }[];
}

/** A signed-in customer's own booking, summarised (no address or health text). */
export interface BookingSummaryDTO {
  id: string;
  reference: string;
  status: BookingStatus;
  serviceName: string | null;
  concernLabel: string | null;
  preferredDate: string;
  preferredTimeSlot: TimeSlot;
  locality: string;
  arrivalWindowStart: Date | null;
  arrivalWindowEnd: Date | null;
  quotedFeePaise: number | null;
  /** Shown once assigned and the practitioner agreed to be shown. */
  practitioner: PractitionerPublicDTO | null;
  cancelReason: CancelReason | null;
  createdAt: Date;
}

/**
 * Tracking (guests at /track, signed-in customers at /account). Only what the
 * brief allows: status, service, preferred date and time, the practitioner
 * from PRACTITIONER_ASSIGNED, visit details from CONFIRMED, charges and the
 * customer's own change requests. It has no field for the address, the
 * contact details or any health-related text, so none can leak.
 */
export interface TrackingBookingDTO {
  id: string;
  reference: string;
  status: BookingStatus;
  /** The service asked for (or set by the team). Null when the customer was not sure. */
  serviceName: string | null;
  preferredDate: string;
  preferredTimeSlot: TimeSlot;
  timeFlexible: boolean;
  createdAt: Date;
  /** Status changes in order, from the booking's events. */
  timeline: { status: BookingStatus; at: Date }[];
  /** From PRACTITIONER_ASSIGNED: name and verified credentials marked showToCustomers. */
  practitioner: PractitionerPublicDTO | null;
  /** From CONFIRMED. */
  visit: {
    arrivalWindowStart: Date | null;
    arrivalWindowEnd: Date | null;
    quotedFeePaise: number | null;
  } | null;
  /**
   * Pending charges are always shown, with their reason: what the customer
   * asked for, when, and the status the booking had then.
   */
  pendingCharges: {
    type: ChargeType;
    amountPaise: number;
    createdAt: Date;
    requestedAt: Date | null;
    statusAtRequest: BookingStatus | null;
  }[];
  /** Part 9: what a Completed visit offers (null before completion). */
  afterVisit: {
    receiptAvailable: boolean;
    feedbackGiven: boolean;
    /** A follow-up request can be started (the booking is Completed). */
    canFollowUp: boolean;
  } | null;
  openChangeRequests: {
    type: ChangeRequestType;
    newDate: string | null;
    newTimeSlot: TimeSlot | null;
    createdAt: Date;
  }[];
  canRequestChange: boolean;
  /** What may apply if the customer asks now (0 = no charge). */
  chargeIfCancelPaise: number;
  chargeIfReschedulePaise: number;
}

/** What a signed-in customer sees for their own booking. */
export interface CustomerBookingDTO extends BookingSummaryDTO {
  contactName: string;
  /** Null once the booking was anonymised (Part 9). */
  contactMobileE164: string | null;
  bookingFor: BookingFor;
  patientName: string | null;
  patientAgeBand: AgeBand;
  /** Null once erased by the retention job or anonymised (Part 9). */
  addressLine: string | null;
  landmark: string | null;
  pinCode: string;
  accessInstructions: string | null;
  concernText: string | null;
  existingCondition: string | null;
  accessibilityNeeds: string | null;
  timeFlexible: boolean;
}

/** Outside the visibility window a practitioner sees only service, date and status. */
export interface PractitionerBookingSummaryDTO {
  id: string;
  reference: string;
  status: BookingStatus;
  serviceName: string | null;
  preferredDate: string;
  arrivalWindowStart: Date | null;
  arrivalWindowEnd: Date | null;
  /** True when the customer's details can be opened now (inside the visibility window). */
  detailsAvailable: boolean;
  /** Present only inside the visibility window, and only on the one-visit view (audit-logged). */
  visitDetails: PractitionerVisitDetailsDTO | null;
}

export interface PractitionerVisitDetailsDTO {
  patientName: string;
  patientAgeBand: AgeBand;
  contactMobileE164: string;
  addressLine: string;
  landmark: string | null;
  locality: string;
  pinCode: string;
  accessInstructions: string | null;
  concernLabel: string | null;
  concernText: string | null;
  existingCondition: string | null;
  accessibilityNeeds: string | null;
  /** A maps search link for the address, built on the server (no embed). */
  mapsUrl: string;
}

/** Representatives and admins. Every read of this is audit-logged. */
export interface StaffBookingDTO extends CustomerBookingDTO {
  userId: string | null;
  isGuest: boolean;
  requestedServiceName: string | null;
  finalServiceName: string | null;
  possibleDuplicate: boolean;
  possibleUrgent: boolean;
  serviceNotOffered: boolean;
  practitionerShareConsentAt: Date | null;
  practitionerShareConsentSource: "FORM" | "CALL" | null;
  assignedPractitionerId: string | null;
  customerAcceptedAt: Date | null;
  customerAcceptedPractitionerId: string | null;
  confirmedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  followUpOfBookingId: string | null;
  updatedAt: Date;
}
