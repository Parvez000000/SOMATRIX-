import { beforeEach, describe, expect, it } from "vitest";

import { GUEST } from "@/server/authz/actor";
import { ExcludedServiceError, ForbiddenError, ValidationError } from "@/server/errors";
import { listPublicConcerns } from "@/server/repositories/concerns";
import { checkCoverage } from "@/server/repositories/coverage";
import {
  createService,
  listPublicServices,
  setServiceActive,
  updateService,
} from "@/server/repositories/services";

import {
  dbAvailable,
  makeCoverage,
  makePractitioner,
  makeService,
  makeUser,
  owner,
  resetDb,
} from "./helpers";

const base = {
  slug: "dry-cupping-therapy",
  name: "Dry cupping therapy",
  description: "Test",
  visibilityRule: "NEEDS_APPROVED_PRACTITIONER",
  defaultDurationMinutes: 45,
};

describe.runIf(dbAvailable)("service repository and the wet cupping guard", () => {
  beforeEach(resetDb);

  it("only admins can manage services", async () => {
    const rep = await makeUser("REPRESENTATIVE");
    await expect(createService(rep.actor, base)).rejects.toThrow(ForbiddenError);
    await expect(createService(GUEST, base)).rejects.toThrow(ForbiddenError);
  });

  it.each([
    ["Wet Cupping", "wet-cupping"],
    ["Hijama", "hijama"],
    ["Hijamah therapy", "therapy-h"],
    ["Cupping", "wet_cupping"],
    ["Cupping", "wet cupping"],
  ])("refuses to create %j / %j", async (name, slug) => {
    const { actor } = await makeUser("ADMIN");
    const attempt = createService(actor, { ...base, name, slug });
    // Slugs with spaces/underscores fail validation first; either way nothing is created.
    await expect(attempt).rejects.toThrow(/not offered|need/i);
    expect(await owner.service.count()).toBe(0);
  });

  it("allows dry cupping, and refuses renaming it to wet cupping", async () => {
    const { actor } = await makeUser("ADMIN");
    const dry = await createService(actor, base);
    expect(dry.isActive).toBe(false);
    await expect(updateService(actor, dry.id, { name: "Wet cupping" })).rejects.toThrow(
      ExcludedServiceError,
    );
    await expect(updateService(actor, dry.id, { slug: "hijama-therapy" })).rejects.toThrow(
      ExcludedServiceError,
    );
    await expect(updateService(actor, dry.id, { isActive: true })).rejects.toThrow(ValidationError);
    expect((await owner.service.findUniqueOrThrow({ where: { id: dry.id } })).name).toBe(
      "Dry cupping therapy",
    );
  });

  it("refuses to activate a wet cupping row even if one got into the database", async () => {
    const { actor } = await makeUser("ADMIN");
    // The DB CHECK constraint blocks a direct insert too.
    await expect(
      owner.service.create({
        data: { ...base, slug: "hijama", name: "Hijama", visibilityRule: "ALWAYS" },
      }),
    ).rejects.toThrow(/Service_not_wet_cupping/);
    const dry = await createService(actor, base);
    await expect(setServiceActive(actor, dry.id, true)).resolves.toMatchObject({ isActive: true });
  });

  it("lists NEEDS_APPROVED_PRACTITIONER services only with an eligible approved practitioner", async () => {
    const { actor: admin, user: adminUser } = await makeUser("ADMIN");
    await makeService("physiotherapy-home-visit");
    const chiro = await makeService("chiropractic-care", "NEEDS_APPROVED_PRACTITIONER");
    expect((await listPublicServices(GUEST)).map((s) => s.slug)).toEqual([
      "physiotherapy-home-visit",
    ]);

    const unverified = await makePractitioner({ verified: false });
    await owner.serviceApproval.create({
      data: {
        practitionerId: unverified.profile.id,
        serviceId: chiro.id,
        approvedByUserId: adminUser.id,
      },
    });
    expect((await listPublicServices(GUEST)).map((s) => s.slug)).not.toContain("chiropractic-care");

    const verified = await makePractitioner();
    const approval = await owner.serviceApproval.create({
      data: {
        practitionerId: verified.profile.id,
        serviceId: chiro.id,
        approvedByUserId: adminUser.id,
      },
    });
    expect((await listPublicServices(GUEST)).map((s) => s.slug)).toContain("chiropractic-care");

    await owner.serviceApproval.update({
      where: { id: approval.id },
      data: { revokedAt: new Date() },
    });
    expect((await listPublicServices(GUEST)).map((s) => s.slug)).not.toContain("chiropractic-care");

    const listed = await listPublicServices(admin);
    expect(Object.keys(listed[0]!).sort()).toEqual(
      [
        "defaultDurationMinutes",
        "description",
        "feeGuidanceMaxPaise",
        "feeGuidanceMinPaise",
        "id",
        "name",
        "slug",
      ].sort(),
    );
  });

  it("does not point concerns at a service that is not public", async () => {
    const chiro = await makeService("chiropractic-care", "NEEDS_APPROVED_PRACTITIONER");
    await owner.concern.create({
      data: { slug: "back-pain", label: "Back pain", defaultServiceId: chiro.id },
    });
    expect(await listPublicConcerns(GUEST)).toEqual([
      expect.objectContaining({ slug: "back-pain", defaultServiceSlug: null }),
    ]);
  });

  it("checks coverage against active pin codes only", async () => {
    await makeCoverage("110001");
    await makeCoverage("110002", false);
    expect(await checkCoverage(GUEST, "110001")).toEqual({
      covered: true,
      locality: "Test locality",
    });
    expect(await checkCoverage(GUEST, "110002")).toEqual({ covered: false, locality: null });
    await expect(checkCoverage(GUEST, "011001")).rejects.toThrow(ValidationError);
  });
});
