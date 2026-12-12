-- Part 8: practitioner portal and visit completion.
-- CreateEnum
CREATE TYPE "PractitionerIssueKind" AS ENUM ('CANNOT_ATTEND', 'ADDRESS_PROBLEM', 'SAFETY_CONCERN');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "deliveredServiceId" UUID,
ADD COLUMN     "visitOutcomeNoteEnc" TEXT;

-- AlterTable
ALTER TABLE "VisitPayment" ADD COLUMN     "noPaymentReason" TEXT,
ALTER COLUMN "method" DROP NOT NULL,
ALTER COLUMN "collectedAt" DROP NOT NULL;

-- AlterTable
ALTER TABLE "StaffTask" ADD COLUMN     "issueKind" "PractitionerIssueKind";

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_deliveredServiceId_fkey" FOREIGN KEY ("deliveredServiceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A payment record is either a collected payment or "no payment collected" with a reason.
ALTER TABLE "VisitPayment" ADD CONSTRAINT "VisitPayment_collected_or_reason" CHECK (
  ("amountPaise" > 0 AND "method" IS NOT NULL AND "collectedAt" IS NOT NULL AND "noPaymentReason" IS NULL)
  OR ("amountPaise" = 0 AND "method" IS NULL AND "collectedAt" IS NULL AND "noPaymentReason" IS NOT NULL)
);

-- An issue kind only belongs on a practitioner issue.
ALTER TABLE "StaffTask" ADD CONSTRAINT "StaffTask_issueKind_only_for_practitioner_issue" CHECK (
  "issueKind" IS NULL OR "type" = 'PRACTITIONER_ISSUE'
);

CREATE INDEX "Booking_deliveredServiceId_idx" ON "Booking"("deliveredServiceId");
