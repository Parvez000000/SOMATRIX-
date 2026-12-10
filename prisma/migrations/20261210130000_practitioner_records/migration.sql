-- Part 5: credential expiry tracking and practitioner record limits.

ALTER TABLE "Credential" ADD COLUMN "expiryWarnedAt" TIMESTAMP(3);
ALTER TABLE "Credential" ADD COLUMN "lapsedAt" TIMESTAMP(3);

CREATE INDEX "Credential_expiresAt_idx" ON "Credential"("expiresAt");

-- At most 5 documents per credential (each is at most 5 MB, checked in code).
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_document_count" CHECK (
  coalesce(array_length("documentKeys", 1), 0) <= 5
);
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_dates_order" CHECK (
  "issuedAt" IS NULL OR "expiresAt" IS NULL OR "issuedAt" <= "expiresAt"
);
-- A verified credential always records who verified it.
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_verified_by" CHECK (
  ("verifiedAt" IS NULL) = ("verifiedByUserId" IS NULL)
);

-- Coverage text limits match the import validation.
ALTER TABLE "CoverageArea" ADD CONSTRAINT "CoverageArea_text_length" CHECK (
  char_length("locality") BETWEEN 1 AND 80 AND char_length("district") BETWEEN 1 AND 80
);

