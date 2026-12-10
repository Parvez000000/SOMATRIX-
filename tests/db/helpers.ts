/**
 * Fixtures for database tests. Uses a separate client connected as the
 * table owner (somatrix_migrator) to set up rows that later parts will create
 * through their own repositories, and to reset tables between tests.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { inject } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import type { Actor } from "@/server/authz/actor";

const dbInfo = inject("db");
export const dbAvailable = dbInfo !== null;

export const owner: PrismaClient = dbInfo
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: dbInfo.ownerUrl }) })
  : (null as unknown as PrismaClient);

const ownerPool = dbInfo ? new Pool({ connectionString: dbInfo.ownerUrl, max: 2 }) : null;

/** Raw SQL as the table owner, for assertions about stored data. Test-only. */
export async function ownerQuery<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const res = await ownerPool!.query(sql, params);
  return res.rows as T[];
}

export async function resetDb(): Promise<void> {
  const tables = await ownerQuery<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  );
  // Table names come from the catalogue, not from input. TRUNCATE skips the
  // append-only row triggers, which is what a test reset needs.
  const list = tables.map((t) => `"${t.tablename.replace(/"/g, '""')}"`).join(", ");
  await ownerQuery(`TRUNCATE ${list} CASCADE`);
}

let counter = 0;
export async function makeUser(role: Role, status: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
  counter += 1;
  const user = await owner.user.create({
    data: { email: `user${counter}@example.test`, name: `Test ${role} ${counter}`, role, status },
  });
  const actor: Actor = { kind: "user", userId: user.id, role, mfa: true };
  return { user, actor };
}

export async function makeCoverage(pinCode = "110001", isActive = true) {
  return owner.coverageArea.create({
    data: { pinCode, locality: "Test locality", district: "Test district", isActive },
  });
}

export async function makeService(
  slug: string,
  visibilityRule: "ALWAYS" | "NEEDS_APPROVED_PRACTITIONER" = "ALWAYS",
) {
  return owner.service.create({
    data: {
      slug,
      name: slug.replace(/-/g, " "),
      description: "Test service",
      visibilityRule,
      isActive: true,
      defaultDurationMinutes: 60,
    },
  });
}

/**
 * A practitioner profile. By default VERIFIED, identity verified, with display
 * consent and covering pin 110001 (created if missing), so they qualify once
 * approved for a service. Pass pinCodes: [] for no service area.
 */
export async function makePractitioner(
  opts: {
    verified?: boolean;
    userStatus?: "ACTIVE" | "SUSPENDED";
    pinCodes?: string[];
  } = {},
) {
  const { user, actor } = await makeUser("PRACTITIONER", opts.userStatus ?? "ACTIVE");
  const verified = opts.verified ?? true;
  const profile = await owner.practitionerProfile.create({
    data: {
      userId: user.id,
      displayName: `Test Practitioner ${counter}`,
      status: verified ? "VERIFIED" : "UNDER_REVIEW",
      identityVerifiedAt: verified ? new Date() : null,
      displayConsentAt: new Date(),
    },
  });
  for (const pinCode of opts.pinCodes ?? ["110001"]) {
    await owner.coverageArea.upsert({
      where: { pinCode },
      create: { pinCode, locality: "Test locality", district: "Test district" },
      update: {},
    });
    await owner.practitionerCoverage.create({ data: { practitionerId: profile.id, pinCode } });
  }
  return { user, actor, profile };
}

/** Today + n days as YYYY-MM-DD (IST calendar is fine for tests at these offsets). */
export function dateInDays(n: number): string {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}

export function bookingInput(overrides: Record<string, unknown> = {}) {
  return {
    contactName: "Asha Test",
    contactMobile: "98765 43210",
    bookingFor: "SELF",
    patientAgeBand: "AGE_60_PLUS",
    addressLine: "House 12, Test Street",
    landmark: "Near the test park",
    locality: "Test locality",
    pinCode: "110001",
    accessInstructions: "Second floor, ring twice",
    concernText: "Knee pain for three months",
    existingCondition: "Knee surgery in 2024",
    preferredDate: dateInDays(3),
    preferredTimeSlot: "MORNING",
    contactConsent: true,
    privacyNoticeAccepted: true,
    emergencyAcknowledged: true,
    chargeRulesAcknowledged: true,
    practitionerShareConsent: true,
    ...overrides,
  };
}
