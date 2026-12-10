-- Part 3: sessions carry the role they were issued for and an idle timeout;
-- users remember the last accepted TOTP time step (replay protection).

-- No session could be created before Part 3, but clear any stray rows so the
-- NOT NULL columns can be added safely.
DELETE FROM "Session";

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "idleExpiresAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "role" "Role" NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "totpLastUsedStep" INTEGER;

ALTER TABLE "Session" ADD CONSTRAINT "Session_idle_before_absolute" CHECK ("idleExpiresAt" <= "expiresAt");
ALTER TABLE "User" ADD CONSTRAINT "User_totp_step_nonnegative" CHECK ("totpLastUsedStep" IS NULL OR "totpLastUsedStep" >= 0);
