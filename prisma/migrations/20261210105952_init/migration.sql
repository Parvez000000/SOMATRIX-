-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CUSTOMER', 'PRACTITIONER', 'REPRESENTATIVE', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "ServiceVisibilityRule" AS ENUM ('ALWAYS', 'NEEDS_APPROVED_PRACTITIONER');

-- CreateEnum
CREATE TYPE "PractitionerStatus" AS ENUM ('APPLIED', 'UNDER_REVIEW', 'VERIFIED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "CredentialType" AS ENUM ('IDENTITY', 'QUALIFICATION', 'REGISTRATION', 'TRAINING');

-- CreateEnum
CREATE TYPE "BookingFor" AS ENUM ('SELF', 'SOMEONE_ELSE');

-- CreateEnum
CREATE TYPE "AgeBand" AS ENUM ('UNDER_18', 'AGE_18_59', 'AGE_60_PLUS');

-- CreateEnum
CREATE TYPE "TimeSlot" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('REQUEST_RECEIVED', 'AWAITING_CUSTOMER_CALL', 'AVAILABILITY_CHECKED', 'PRACTITIONER_ASSIGNED', 'CONFIRMED', 'VISIT_IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "CancelReason" AS ENUM ('CUSTOMER_REQUEST', 'OUT_OF_AREA', 'NO_PRACTITIONER', 'UNREACHABLE', 'SPAM_OR_INVALID', 'NOT_SUITABLE', 'OTHER');

-- CreateEnum
CREATE TYPE "InitiatedBy" AS ENUM ('CUSTOMER', 'SOMATRIX');

-- CreateEnum
CREATE TYPE "ConsentSource" AS ENUM ('FORM', 'CALL');

-- CreateEnum
CREATE TYPE "VisitOutcome" AS ENUM ('SERVICE_PROVIDED', 'NOT_SUITABLE_REFERRED', 'CUSTOMER_UNAVAILABLE', 'OTHER');

-- CreateEnum
CREATE TYPE "ActorRole" AS ENUM ('GUEST', 'CUSTOMER', 'PRACTITIONER', 'REPRESENTATIVE', 'ADMIN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "BookingEventType" AS ENUM ('CREATED', 'STATUS_CHANGED', 'PRACTITIONER_ASSIGNED', 'PRACTITIONER_UNASSIGNED', 'CONSENT_RECORDED', 'CUSTOMER_ACCEPTED', 'FEE_QUOTED', 'WINDOW_SET', 'FLAG_CHANGED', 'CHANGE_REQUESTED', 'CHANGE_REQUEST_HANDLED', 'CHARGE_CREATED', 'CHARGE_WAIVED', 'PAYMENT_RECORDED');

-- CreateEnum
CREATE TYPE "CommChannel" AS ENUM ('CALL', 'WHATSAPP', 'SMS', 'OTHER');

-- CreateEnum
CREATE TYPE "CommDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "ChangeRequestType" AS ENUM ('CANCEL', 'RESCHEDULE');

-- CreateEnum
CREATE TYPE "ChangeRequestStatus" AS ENUM ('OPEN', 'APPLIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ChargeType" AS ENUM ('CANCELLATION', 'RESCHEDULE');

-- CreateEnum
CREATE TYPE "ChargeStatus" AS ENUM ('PENDING', 'WAIVED', 'COLLECTED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'OTHER');

-- CreateEnum
CREATE TYPE "StaffTaskType" AS ENUM ('PRACTITIONER_ISSUE', 'DATA_REQUEST', 'SERVICE_NOT_OFFERED', 'OTHER');

-- CreateEnum
CREATE TYPE "StaffTaskStatus" AS ENUM ('OPEN', 'DONE');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('CONTACT', 'PRIVACY_NOTICE', 'EMERGENCY_ACK', 'CHARGE_RULES', 'PRACTITIONER_SHARE', 'PRACTITIONER_DISPLAY');

-- CreateEnum
CREATE TYPE "ContactMessageStatus" AS ENUM ('NEW', 'HANDLED');

-- CreateEnum
CREATE TYPE "DataRequestType" AS ENUM ('EXPORT', 'DELETE', 'CORRECTION');

-- CreateEnum
CREATE TYPE "DataRequestStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AvailabilityExceptionKind" AS ENUM ('UNAVAILABLE', 'EXTRA_AVAILABLE');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "name" TEXT NOT NULL,
    "mobileE164" TEXT,
    "role" "Role" NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "emailVerifiedAt" TIMESTAMP(3),
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "passwordChangedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "totpSecretEnc" TEXT,
    "totpEnabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecoveryCode" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "mfaPassedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvitationToken" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "invitedById" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvitationToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailVerificationToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "visibilityRule" "ServiceVisibilityRule" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "defaultDurationMinutes" INTEGER NOT NULL,
    "feeGuidanceMinPaise" INTEGER,
    "feeGuidanceMaxPaise" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Concern" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "defaultServiceId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Concern_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoverageArea" (
    "id" UUID NOT NULL,
    "pinCode" TEXT NOT NULL,
    "locality" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoverageArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PractitionerProfile" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "bio" TEXT,
    "photoKey" TEXT,
    "displayConsentAt" TIMESTAMP(3),
    "status" "PractitionerStatus" NOT NULL DEFAULT 'APPLIED',
    "identityVerifiedAt" TIMESTAMP(3),
    "verifiedByUserId" UUID,
    "notesEnc" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PractitionerProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Credential" (
    "id" UUID NOT NULL,
    "practitionerId" UUID NOT NULL,
    "type" "CredentialType" NOT NULL,
    "title" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "number" TEXT,
    "issuedAt" DATE,
    "expiresAt" DATE,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "verifiedAt" TIMESTAMP(3),
    "verifiedByUserId" UUID,
    "showToCustomers" BOOLEAN NOT NULL DEFAULT false,
    "documentKeys" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceApproval" (
    "id" UUID NOT NULL,
    "practitionerId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "approvedByUserId" UUID NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scopeNotes" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" UUID,

    CONSTRAINT "ServiceApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PractitionerCoverage" (
    "id" UUID NOT NULL,
    "practitionerId" UUID NOT NULL,
    "pinCode" TEXT NOT NULL,

    CONSTRAINT "PractitionerCoverage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvailabilityRule" (
    "id" UUID NOT NULL,
    "practitionerId" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "validFrom" DATE,
    "validUntil" DATE,
    "updatedByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvailabilityRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvailabilityException" (
    "id" UUID NOT NULL,
    "practitionerId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" "AvailabilityExceptionKind" NOT NULL,
    "startMinute" INTEGER,
    "endMinute" INTEGER,
    "updatedByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvailabilityException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "guestAccessTokenHash" TEXT,
    "userId" UUID,
    "contactName" TEXT NOT NULL,
    "contactMobileE164" TEXT NOT NULL,
    "bookingFor" "BookingFor" NOT NULL,
    "patientName" TEXT,
    "patientAgeBand" "AgeBand" NOT NULL,
    "requestedServiceId" UUID,
    "concernId" UUID,
    "finalServiceId" UUID,
    "concernTextEnc" TEXT,
    "existingConditionEnc" TEXT,
    "accessibilityNeedsEnc" TEXT,
    "addressLineEnc" TEXT NOT NULL,
    "landmarkEnc" TEXT,
    "accessInstructionsEnc" TEXT,
    "locality" TEXT NOT NULL,
    "pinCode" TEXT NOT NULL,
    "preferredDate" DATE NOT NULL,
    "preferredTimeSlot" "TimeSlot" NOT NULL,
    "timeFlexible" BOOLEAN NOT NULL DEFAULT false,
    "status" "BookingStatus" NOT NULL DEFAULT 'REQUEST_RECEIVED',
    "possibleDuplicate" BOOLEAN NOT NULL DEFAULT false,
    "possibleUrgent" BOOLEAN NOT NULL DEFAULT false,
    "serviceNotOffered" BOOLEAN NOT NULL DEFAULT false,
    "contactConsentAt" TIMESTAMP(3) NOT NULL,
    "emergencyAckAt" TIMESTAMP(3) NOT NULL,
    "chargeRulesAckAt" TIMESTAMP(3) NOT NULL,
    "privacyNoticeVersion" TEXT NOT NULL,
    "practitionerShareConsentAt" TIMESTAMP(3),
    "practitionerShareConsentSource" "ConsentSource",
    "assignedPractitionerId" UUID,
    "arrivalWindowStart" TIMESTAMP(3),
    "arrivalWindowEnd" TIMESTAMP(3),
    "quotedFeePaise" INTEGER,
    "customerAcceptedAt" TIMESTAMP(3),
    "customerAcceptedPractitionerId" UUID,
    "confirmedAt" TIMESTAMP(3),
    "visitStartedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "visitOutcome" "VisitOutcome",
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" "CancelReason",
    "cancelledBy" "InitiatedBy",
    "followUpOfBookingId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingEvent" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "type" "BookingEventType" NOT NULL,
    "fromStatus" "BookingStatus",
    "toStatus" "BookingStatus",
    "actorUserId" UUID,
    "actorRole" "ActorRole" NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommunicationLog" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "channel" "CommChannel" NOT NULL,
    "direction" "CommDirection" NOT NULL,
    "noteEnc" TEXT,
    "byUserId" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunicationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequest" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "type" "ChangeRequestType" NOT NULL,
    "initiatedBy" "InitiatedBy" NOT NULL,
    "requestedNewDate" DATE,
    "requestedNewTimeSlot" "TimeSlot",
    "statusAtRequest" "BookingStatus" NOT NULL,
    "status" "ChangeRequestStatus" NOT NULL DEFAULT 'OPEN',
    "handledByUserId" UUID,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerCharge" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "changeRequestId" UUID,
    "type" "ChargeType" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "status" "ChargeStatus" NOT NULL DEFAULT 'PENDING',
    "waiverReason" TEXT,
    "waivedByUserId" UUID,
    "waivedAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitPayment" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL,
    "recordedByUserId" UUID NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitNote" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "contentEnc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffTask" (
    "id" UUID NOT NULL,
    "type" "StaffTaskType" NOT NULL,
    "bookingId" UUID,
    "dataRequestId" UUID,
    "raisedByUserId" UUID,
    "status" "StaffTaskStatus" NOT NULL DEFAULT 'OPEN',
    "noteEnc" TEXT,
    "doneByUserId" UUID,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "bookingId" UUID,
    "type" "ConsentType" NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "source" "ConsentSource" NOT NULL,
    "recordedByUserId" UUID,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    "ipHash" TEXT,

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorUserId" UUID,
    "actorRole" "ActorRole" NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "metadata" JSONB,
    "ipHash" TEXT,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactMessage" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "mobileE164" TEXT,
    "email" TEXT,
    "messageEnc" TEXT NOT NULL,
    "status" "ContactMessageStatus" NOT NULL DEFAULT 'NEW',
    "handledByUserId" UUID,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataRequest" (
    "id" UUID NOT NULL,
    "type" "DataRequestType" NOT NULL,
    "userId" UUID,
    "bookingId" UUID,
    "requesterReference" TEXT NOT NULL,
    "detailsEnc" TEXT,
    "status" "DataRequestStatus" NOT NULL DEFAULT 'OPEN',
    "handledByUserId" UUID,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedByUserId" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "RecoveryCode_userId_idx" ON "RecoveryCode"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvitationToken_tokenHash_key" ON "InvitationToken"("tokenHash");

-- CreateIndex
CREATE INDEX "InvitationToken_email_idx" ON "InvitationToken"("email");

-- CreateIndex
CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");

-- CreateIndex
CREATE INDEX "EmailVerificationToken_userId_idx" ON "EmailVerificationToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Service_slug_key" ON "Service"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Concern_slug_key" ON "Concern"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "CoverageArea_pinCode_key" ON "CoverageArea"("pinCode");

-- CreateIndex
CREATE UNIQUE INDEX "PractitionerProfile_userId_key" ON "PractitionerProfile"("userId");

-- CreateIndex
CREATE INDEX "Credential_practitionerId_idx" ON "Credential"("practitionerId");

-- CreateIndex
CREATE INDEX "ServiceApproval_serviceId_revokedAt_idx" ON "ServiceApproval"("serviceId", "revokedAt");

-- CreateIndex
CREATE INDEX "ServiceApproval_practitionerId_idx" ON "ServiceApproval"("practitionerId");

-- CreateIndex
CREATE INDEX "PractitionerCoverage_pinCode_idx" ON "PractitionerCoverage"("pinCode");

-- CreateIndex
CREATE UNIQUE INDEX "PractitionerCoverage_practitionerId_pinCode_key" ON "PractitionerCoverage"("practitionerId", "pinCode");

-- CreateIndex
CREATE INDEX "AvailabilityRule_practitionerId_weekday_idx" ON "AvailabilityRule"("practitionerId", "weekday");

-- CreateIndex
CREATE INDEX "AvailabilityException_practitionerId_date_idx" ON "AvailabilityException"("practitionerId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_referenceCode_key" ON "Booking"("referenceCode");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_guestAccessTokenHash_key" ON "Booking"("guestAccessTokenHash");

-- CreateIndex
CREATE INDEX "Booking_status_createdAt_idx" ON "Booking"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_pinCode_idx" ON "Booking"("pinCode");

-- CreateIndex
CREATE INDEX "Booking_userId_createdAt_idx" ON "Booking"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_assignedPractitionerId_arrivalWindowStart_arrivalWi_idx" ON "Booking"("assignedPractitionerId", "arrivalWindowStart", "arrivalWindowEnd");

-- CreateIndex
CREATE INDEX "Booking_contactMobileE164_createdAt_idx" ON "Booking"("contactMobileE164", "createdAt");

-- CreateIndex
CREATE INDEX "BookingEvent_bookingId_createdAt_idx" ON "BookingEvent"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "CommunicationLog_bookingId_at_idx" ON "CommunicationLog"("bookingId", "at");

-- CreateIndex
CREATE INDEX "ChangeRequest_bookingId_idx" ON "ChangeRequest"("bookingId");

-- CreateIndex
CREATE INDEX "ChangeRequest_status_createdAt_idx" ON "ChangeRequest"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerCharge_changeRequestId_key" ON "CustomerCharge"("changeRequestId");

-- CreateIndex
CREATE INDEX "CustomerCharge_bookingId_idx" ON "CustomerCharge"("bookingId");

-- CreateIndex
CREATE INDEX "CustomerCharge_status_idx" ON "CustomerCharge"("status");

-- CreateIndex
CREATE UNIQUE INDEX "VisitPayment_bookingId_key" ON "VisitPayment"("bookingId");

-- CreateIndex
CREATE INDEX "VisitNote_bookingId_idx" ON "VisitNote"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_bookingId_key" ON "Feedback"("bookingId");

-- CreateIndex
CREATE INDEX "StaffTask_status_createdAt_idx" ON "StaffTask"("status", "createdAt");

-- CreateIndex
CREATE INDEX "StaffTask_bookingId_idx" ON "StaffTask"("bookingId");

-- CreateIndex
CREATE INDEX "ConsentRecord_userId_idx" ON "ConsentRecord"("userId");

-- CreateIndex
CREATE INDEX "ConsentRecord_bookingId_idx" ON "ConsentRecord"("bookingId");

-- CreateIndex
CREATE INDEX "AuditLog_targetType_targetId_createdAt_idx" ON "AuditLog"("targetType", "targetId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorUserId_createdAt_idx" ON "AuditLog"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "ContactMessage_status_createdAt_idx" ON "ContactMessage"("status", "createdAt");

-- CreateIndex
CREATE INDEX "DataRequest_status_createdAt_idx" ON "DataRequest"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "RecoveryCode" ADD CONSTRAINT "RecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitationToken" ADD CONSTRAINT "InvitationToken_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Concern" ADD CONSTRAINT "Concern_defaultServiceId_fkey" FOREIGN KEY ("defaultServiceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PractitionerProfile" ADD CONSTRAINT "PractitionerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_practitionerId_fkey" FOREIGN KEY ("practitionerId") REFERENCES "PractitionerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceApproval" ADD CONSTRAINT "ServiceApproval_practitionerId_fkey" FOREIGN KEY ("practitionerId") REFERENCES "PractitionerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceApproval" ADD CONSTRAINT "ServiceApproval_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PractitionerCoverage" ADD CONSTRAINT "PractitionerCoverage_practitionerId_fkey" FOREIGN KEY ("practitionerId") REFERENCES "PractitionerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PractitionerCoverage" ADD CONSTRAINT "PractitionerCoverage_pinCode_fkey" FOREIGN KEY ("pinCode") REFERENCES "CoverageArea"("pinCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvailabilityRule" ADD CONSTRAINT "AvailabilityRule_practitionerId_fkey" FOREIGN KEY ("practitionerId") REFERENCES "PractitionerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvailabilityException" ADD CONSTRAINT "AvailabilityException_practitionerId_fkey" FOREIGN KEY ("practitionerId") REFERENCES "PractitionerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_requestedServiceId_fkey" FOREIGN KEY ("requestedServiceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_finalServiceId_fkey" FOREIGN KEY ("finalServiceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_concernId_fkey" FOREIGN KEY ("concernId") REFERENCES "Concern"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_assignedPractitionerId_fkey" FOREIGN KEY ("assignedPractitionerId") REFERENCES "PractitionerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_followUpOfBookingId_fkey" FOREIGN KEY ("followUpOfBookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingEvent" ADD CONSTRAINT "BookingEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunicationLog" ADD CONSTRAINT "CommunicationLog_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerCharge" ADD CONSTRAINT "CustomerCharge_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerCharge" ADD CONSTRAINT "CustomerCharge_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "ChangeRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitPayment" ADD CONSTRAINT "VisitPayment_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitNote" ADD CONSTRAINT "VisitNote_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_dataRequestId_fkey" FOREIGN KEY ("dataRequestId") REFERENCES "DataRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================================
-- Hand-written constraints (not expressible in the Prisma schema).
-- See docs/DATABASE.md.
-- ============================================================================

-- Wet cupping / hijama must never exist as a service (defence in depth; the
-- primary check is src/server/services/serviceGuard.ts). Lowercase, drop
-- whitespace, hyphens, underscores and dash punctuation, then look for the
-- banned stems.
ALTER TABLE "Service" ADD CONSTRAINT "Service_not_wet_cupping" CHECK (
  regexp_replace(lower("name" || ' ' || "slug"), '[[:space:]_‐‑‒–—―−-]', '', 'g') !~ '(wetcupping|hijama)'
);
ALTER TABLE "Service" ADD CONSTRAINT "Service_fee_guidance_valid" CHECK (
  ("feeGuidanceMinPaise" IS NULL OR "feeGuidanceMinPaise" >= 0)
  AND ("feeGuidanceMaxPaise" IS NULL OR "feeGuidanceMaxPaise" >= 0)
  AND ("feeGuidanceMinPaise" IS NULL OR "feeGuidanceMaxPaise" IS NULL OR "feeGuidanceMinPaise" <= "feeGuidanceMaxPaise")
);
ALTER TABLE "Service" ADD CONSTRAINT "Service_duration_positive" CHECK ("defaultDurationMinutes" > 0);

ALTER TABLE "User" ADD CONSTRAINT "User_email_lowercase" CHECK ("email" = lower("email"));
ALTER TABLE "User" ADD CONSTRAINT "User_mobile_e164" CHECK ("mobileE164" IS NULL OR "mobileE164" ~ '^\+91[6-9][0-9]{9}$');
ALTER TABLE "User" ADD CONSTRAINT "User_failed_login_nonnegative" CHECK ("failedLoginCount" >= 0);

ALTER TABLE "InvitationToken" ADD CONSTRAINT "InvitationToken_staff_role" CHECK ("role" <> 'CUSTOMER');
ALTER TABLE "InvitationToken" ADD CONSTRAINT "InvitationToken_email_lowercase" CHECK ("email" = lower("email"));

ALTER TABLE "CoverageArea" ADD CONSTRAINT "CoverageArea_pin_format" CHECK ("pinCode" ~ '^[1-9][0-9]{5}$');

ALTER TABLE "Booking" ADD CONSTRAINT "Booking_pin_format" CHECK ("pinCode" ~ '^[1-9][0-9]{5}$');
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_mobile_e164" CHECK ("contactMobileE164" ~ '^\+91[6-9][0-9]{9}$');
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_reference_format" CHECK ("referenceCode" ~ '^[0-9A-HJKMNP-TV-Z]{10}$');
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_patient_name" CHECK ("bookingFor" = 'SELF' OR "patientName" IS NOT NULL);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_fee_nonnegative" CHECK ("quotedFeePaise" IS NULL OR "quotedFeePaise" >= 0);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_window_order" CHECK (
  "arrivalWindowStart" IS NULL OR "arrivalWindowEnd" IS NULL OR "arrivalWindowStart" < "arrivalWindowEnd"
);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_consent_source" CHECK (
  ("practitionerShareConsentAt" IS NULL) = ("practitionerShareConsentSource" IS NULL)
);

ALTER TABLE "PractitionerCoverage" ADD CONSTRAINT "PractitionerCoverage_pin_format" CHECK ("pinCode" ~ '^[1-9][0-9]{5}$');

ALTER TABLE "AvailabilityRule" ADD CONSTRAINT "AvailabilityRule_valid" CHECK (
  "weekday" BETWEEN 0 AND 6 AND "startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute"
);
ALTER TABLE "AvailabilityException" ADD CONSTRAINT "AvailabilityException_valid" CHECK (
  ("startMinute" IS NULL AND "endMinute" IS NULL)
  OR ("startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute")
);

ALTER TABLE "CustomerCharge" ADD CONSTRAINT "CustomerCharge_amount_nonnegative" CHECK ("amountPaise" >= 0);
ALTER TABLE "CustomerCharge" ADD CONSTRAINT "CustomerCharge_waiver" CHECK (
  "status" <> 'WAIVED' OR ("waiverReason" IS NOT NULL AND "waivedByUserId" IS NOT NULL AND "waivedAt" IS NOT NULL)
);
ALTER TABLE "VisitPayment" ADD CONSTRAINT "VisitPayment_amount_nonnegative" CHECK ("amountPaise" >= 0);
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_rating_range" CHECK ("rating" BETWEEN 1 AND 5);

ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_one_subject" CHECK (
  ("userId" IS NULL) <> ("bookingId" IS NULL)
);
ALTER TABLE "ContactMessage" ADD CONSTRAINT "ContactMessage_has_contact" CHECK (
  "mobileE164" IS NOT NULL OR "email" IS NOT NULL
);

-- One active (non-revoked) approval per practitioner and service.
CREATE UNIQUE INDEX "ServiceApproval_active_unique"
  ON "ServiceApproval" ("practitionerId", "serviceId") WHERE "revokedAt" IS NULL;

-- Append-only history tables. Fires for every role, including the owner.
CREATE FUNCTION somatrix_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER "AuditLog_append_only" BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION somatrix_reject_change();
CREATE TRIGGER "BookingEvent_append_only" BEFORE UPDATE OR DELETE ON "BookingEvent"
  FOR EACH ROW EXECUTE FUNCTION somatrix_reject_change();
