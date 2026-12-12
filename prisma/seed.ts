/**
 * Seed: services, concerns and default settings. Safe to run more than once:
 * it only creates what is missing and never overwrites admin changes.
 *
 *   npm run db:seed        (uses MIGRATION_DATABASE_URL, falling back to DATABASE_URL)
 *
 * Does NOT seed wet cupping (and the guard would refuse it anyway).
 * Does NOT seed pin codes: the admin imports coverage in Part 5.
 * Sample practitioners are created only when APP_ENV=development, are named
 * "Sample Practitioner N", have no password and cannot sign in.
 */
import { PrismaPg } from "@prisma/adapter-pg";

import { type Prisma, PrismaClient } from "../src/generated/prisma/client";
import { assertServiceAllowed } from "../src/server/services/serviceGuard";
import { DEFAULT_SETTINGS } from "../src/server/settings/definitions";

const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("Set MIGRATION_DATABASE_URL or DATABASE_URL to seed.");
  process.exit(1);
}
const appEnv = process.env.APP_ENV;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

// Descriptions: NEEDS CLINICAL REVIEW (listed in docs/PLACEHOLDERS.md).
const SERVICES: Prisma.ServiceCreateInput[] = [
  {
    slug: "physiotherapy-home-visit",
    name: "Physiotherapy home visit",
    description:
      "A qualified physiotherapist visits you at home to understand your concern, assess it and provide therapy within their verified qualifications and scope. [NEEDS CLINICAL REVIEW]",
    visibilityRule: "ALWAYS",
    isActive: true,
    defaultDurationMinutes: DEFAULT_SETTINGS.defaultVisitMinutes,
    sortOrder: 10,
  },
  {
    slug: "chiropractic-care",
    name: "Chiropractic care",
    description:
      "Offered only when a verified practitioner approved for it, within their lawful scope, is available. [NEEDS CLINICAL REVIEW]",
    visibilityRule: "NEEDS_APPROVED_PRACTITIONER",
    // Active, but listed only while a qualifying practitioner is approved for
    // it (getPublicServices). Approving one makes it appear.
    isActive: true,
    defaultDurationMinutes: DEFAULT_SETTINGS.defaultVisitMinutes,
    sortOrder: 20,
  },
  {
    slug: "dry-cupping-therapy",
    name: "Dry cupping therapy",
    description:
      "Offered only when a verified practitioner approved for it is available, after suitability checks. [NEEDS CLINICAL REVIEW]",
    visibilityRule: "NEEDS_APPROVED_PRACTITIONER",
    // Active, but listed only while a qualifying practitioner is approved for
    // it (getPublicServices). Approving one makes it appear.
    isActive: true,
    defaultDurationMinutes: DEFAULT_SETTINGS.defaultVisitMinutes,
    sortOrder: 30,
  },
];

const CONCERNS: { slug: string; label: string }[] = [
  { slug: "long-term-body-pain", label: "Long-term body pain" },
  { slug: "neck-pain", label: "Cervical / neck pain" },
  { slug: "back-pain", label: "Back pain" },
  { slug: "shoulder-pain", label: "Shoulder pain" },
  { slug: "knee-pain", label: "Knee pain" },
  { slug: "mobility-or-stiffness", label: "Mobility or stiffness" },
  {
    slug: "rehabilitation-after-injury-or-surgery",
    label: "Rehabilitation after injury or surgery",
  },
  {
    slug: "other-physiotherapy-concern",
    label: "Other physiotherapy-related concern (subject to screening)",
  },
];

async function main() {
  for (const s of SERVICES) {
    assertServiceAllowed(s);
    await prisma.service.upsert({ where: { slug: s.slug }, create: s, update: {} });
  }
  const physio = await prisma.service.findUniqueOrThrow({
    where: { slug: "physiotherapy-home-visit" },
  });

  for (const [i, c] of CONCERNS.entries()) {
    await prisma.concern.upsert({
      where: { slug: c.slug },
      create: { ...c, sortOrder: (i + 1) * 10, defaultServiceId: physio.id },
      update: {},
    });
  }

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    // An unset setting (null, for example retentionDaysSensitive) is stored as no row.
    if (value === null) continue;
    await prisma.setting.upsert({ where: { key }, create: { key, value }, update: {} });
  }

  if (appEnv === "development") {
    for (const n of [1, 2]) {
      const email = `sample-practitioner-${n}@example.invalid`;
      const user = await prisma.user.upsert({
        where: { email },
        // launch-content-allow: sample-practitioner (development databases only, see the APP_ENV check above)
        create: { email, name: `Sample Practitioner ${n}`, role: "PRACTITIONER", status: "ACTIVE" },
        update: {},
      });
      const profile = await prisma.practitionerProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          displayName: `Sample Practitioner ${n}`, // launch-content-allow: sample-practitioner
          bio: "Development-only sample record. Not a real person.",
          status: "VERIFIED",
          identityVerifiedAt: new Date(),
          displayConsentAt: new Date(),
        },
        update: {},
      });
      const existing = await prisma.serviceApproval.findFirst({
        where: { practitionerId: profile.id, serviceId: physio.id, revokedAt: null },
      });
      if (!existing) {
        await prisma.serviceApproval.create({
          data: {
            practitionerId: profile.id,
            serviceId: physio.id,
            approvedByUserId: user.id,
            scopeNotes: "Development sample approval",
          },
        });
      }
    }
    console.log("Seeded development sample practitioners (no passwords, cannot sign in).");
  }

  console.log(
    `Seeded ${SERVICES.length} services, ${CONCERNS.length} concerns and ${Object.keys(DEFAULT_SETTINGS).length} settings.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
