/**
 * Part 5 acceptance: service visibility through the real admin flow,
 * credential expiry, eligibility reasons, practitioner record scoping,
 * uploads, the wet cupping approval guard, availability and coverage import.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { testObjects } from "@/lib/providers/storage";
import { addDays, dateOnlyToDb, istDateString, istWallClockToUtc } from "@/lib/utils/time";
import { GUEST } from "@/server/authz/actor";
import {
  ExcludedServiceError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/errors";
import {
  addAvailabilityException,
  addWeeklyRule,
  getAvailability,
  removeWeeklyRule,
} from "@/server/repositories/availability";
import { createBookingRequest } from "@/server/services/bookingService";
import {
  addCoverageArea,
  checkCoverage,
  importCoverageCsv,
  previewCoverageImport,
  searchCoverage,
  setCoverageAreaActive,
} from "@/server/repositories/coverage";
import { getEligiblePractitioners } from "@/server/repositories/eligibility";
import {
  addCredential,
  addCredentialDocument,
  addPractitionerPinCodes,
  approveService,
  changePractitionerStatus,
  createPractitionerProfile,
  getOwnPractitionerRecord,
  getPractitionerRecord,
  openCredentialDocument,
  revokeServiceApproval,
  runCredentialExpiryJob,
  updateCredential,
  updateOwnPractitionerProfile,
  uploadPractitionerPhoto,
  verifyCredential,
} from "@/server/repositories/practitioners";
import { getPublicServices } from "@/server/repositories/services";

import { ctx, makeAccount, signInWithMfa, totpAt } from "./authHelpers";
import {
  bookingInput,
  dbAvailable,
  makePractitioner,
  makeService,
  makeUser,
  owner,
  ownerQuery,
  resetDb,
} from "./helpers";

const PDF = new Uint8Array(Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n"));
const pdfFile = (name = "certificate.pdf") => new File([PDF], name, { type: "application/pdf" });

async function seedCatalogue() {
  const physio = await makeService("physiotherapy-home-visit");
  const dry = await makeService("dry-cupping-therapy", "NEEDS_APPROVED_PRACTITIONER");
  await owner.coverageArea.create({
    data: { pinCode: "110017", locality: "Malviya Nagar", district: "South Delhi" },
  });
  return { physio, dry };
}

async function signedInAdmin(now: Date) {
  const { email } = await makeAccount("ADMIN");
  return signInWithMfa(email, now);
}

/** An invited practitioner taken through the admin flow to VERIFIED and approved for a service. */
async function verifyThroughAdminFlow(
  admin: Awaited<ReturnType<typeof signedInAdmin>>,
  serviceId: string,
  now: Date,
  registrationExpires: string,
) {
  const { user } = await makeUser("PRACTITIONER");
  const { id } = await createPractitionerProfile(admin.actor, {
    userId: user.id,
    displayName: "Asha Verma",
  });
  const credIds: Record<string, string> = {};
  for (const [type, title, expiresAt] of [
    ["IDENTITY", "Identity document", ""],
    ["QUALIFICATION", "Bachelor of Physiotherapy", ""],
    ["REGISTRATION", "State council registration", registrationExpires],
    ["TRAINING", "Dry cupping training", ""],
  ] as const) {
    const c = await addCredential(admin.actor, {
      practitionerId: id,
      type,
      title,
      issuer: "Test issuer",
      expiresAt,
      isRequired: "yes",
    });
    credIds[type] = c.id;
    await verifyCredential(admin.actor, { credentialId: c.id }, ctx, now);
  }
  await addPractitionerPinCodes(admin.actor, { practitionerId: id, pinCodes: "110017" });
  await changePractitionerStatus(
    admin.actor,
    { practitionerId: id, status: "UNDER_REVIEW" },
    ctx,
    now,
  );
  const later = new Date(now.getTime() + 60_000);
  await changePractitionerStatus(
    admin.actor,
    { practitionerId: id, status: "VERIFIED", totpCode: await totpAt(admin.secret, later) },
    ctx,
    later,
  );
  await approveService(admin.actor, {
    practitionerId: id,
    serviceId,
    scopeNotes: "Back and shoulders",
  });
  return { practitionerId: id, userId: user.id, credIds };
}

describe.runIf(dbAvailable)("Part 5: services, coverage and practitioners", () => {
  beforeEach(async () => {
    await resetDb();
    testObjects.clear();
  });

  describe("service visibility (done-when flow)", () => {
    it("lists only Physiotherapy until an admin verifies and approves a practitioner for Dry cupping; an expired registration removes it", async () => {
      const { dry } = await seedCatalogue();
      const now = new Date();
      expect((await getPublicServices(now)).map((s) => s.slug)).toEqual([
        "physiotherapy-home-visit",
      ]);

      const admin = await signedInAdmin(now);
      const regExpiry = addDays(istDateString(now), 10);
      const p = await verifyThroughAdminFlow(admin, dry.id, now, regExpiry);
      expect((await getPublicServices(now)).map((s) => s.slug).sort()).toEqual([
        "dry-cupping-therapy",
        "physiotherapy-home-visit",
      ]);

      // The registration expires: the service disappears and the practitioner is not eligible.
      const after = new Date(dateOnlyToDb(addDays(regExpiry, 1)).getTime() + 12 * 3_600_000);
      expect((await getPublicServices(after)).map((s) => s.slug)).toEqual([
        "physiotherapy-home-visit",
      ]);

      // Renewing (new validity date) clears verification: still hidden until re-verified.
      const renewed = addDays(regExpiry, 365);
      const res = await updateCredential(
        admin.actor,
        {
          credentialId: p.credIds.REGISTRATION,
          type: "REGISTRATION",
          title: "State council registration",
          issuer: "Test issuer",
          expiresAt: renewed,
          isRequired: "yes",
        },
        ctx,
        after,
      );
      expect(res.verificationCleared).toBe(true);
      expect((await getPublicServices(after)).map((s) => s.slug)).not.toContain(
        "dry-cupping-therapy",
      );
      await verifyCredential(admin.actor, { credentialId: p.credIds.REGISTRATION }, ctx, after);
      expect((await getPublicServices(after)).map((s) => s.slug)).toContain("dry-cupping-therapy");

      // Revoking the approval hides it again.
      const approval = await owner.serviceApproval.findFirstOrThrow({
        where: { practitionerId: p.practitionerId, revokedAt: null },
      });
      await revokeServiceApproval(admin.actor, approval.id);
      expect((await getPublicServices(after)).map((s) => s.slug)).not.toContain(
        "dry-cupping-therapy",
      );
    });

    it("needs every qualifying rule (suspended, no active pin code, inactive service)", async () => {
      const { dry } = await seedCatalogue();
      const { user: adminUser } = await makeUser("ADMIN");
      const p = await makePractitioner({ pinCodes: ["110017"] });
      await owner.serviceApproval.create({
        data: { practitionerId: p.profile.id, serviceId: dry.id, approvedByUserId: adminUser.id },
      });
      const slugs = async () => (await getPublicServices()).map((s) => s.slug);
      expect(await slugs()).toContain("dry-cupping-therapy");

      await owner.coverageArea.update({ where: { pinCode: "110017" }, data: { isActive: false } });
      expect(await slugs()).not.toContain("dry-cupping-therapy");
      await owner.coverageArea.update({ where: { pinCode: "110017" }, data: { isActive: true } });

      await owner.practitionerProfile.update({
        where: { id: p.profile.id },
        data: { status: "SUSPENDED" },
      });
      expect(await slugs()).not.toContain("dry-cupping-therapy");
      await owner.practitionerProfile.update({
        where: { id: p.profile.id },
        data: { status: "VERIFIED" },
      });

      await owner.user.update({ where: { id: p.user.id }, data: { status: "SUSPENDED" } });
      expect(await slugs()).not.toContain("dry-cupping-therapy");
      await owner.user.update({ where: { id: p.user.id }, data: { status: "ACTIVE" } });

      await owner.service.update({ where: { id: dry.id }, data: { isActive: false } });
      expect(await slugs()).not.toContain("dry-cupping-therapy");
    });

    it("hides a service whose practitioner's required credential has expired", async () => {
      const { dry } = await seedCatalogue();
      const { user: adminUser } = await makeUser("ADMIN");
      const p = await makePractitioner({ pinCodes: ["110017"] });
      await owner.serviceApproval.create({
        data: { practitionerId: p.profile.id, serviceId: dry.id, approvedByUserId: adminUser.id },
      });
      await owner.credential.create({
        data: {
          practitionerId: p.profile.id,
          type: "REGISTRATION",
          title: "Registration",
          issuer: "Council",
          expiresAt: dateOnlyToDb(addDays(istDateString(new Date()), -1)),
          verifiedAt: new Date(),
          verifiedByUserId: adminUser.id,
        },
      });
      expect((await getPublicServices()).map((s) => s.slug)).not.toContain("dry-cupping-therapy");
    });

    it("re-checks the service when a booking is created", async () => {
      const { dry } = await seedCatalogue();
      await expect(
        createBookingRequest(GUEST, bookingInput({ pinCode: "110017", serviceId: dry.id })),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe("wet cupping guard on approvals", () => {
    it("never approves a practitioner for a wet cupping service, even if one got into the database", async () => {
      const now = new Date();
      const admin = await signedInAdmin(now);
      const p = await makePractitioner({ pinCodes: [] });
      // Simulate a row that slipped past the database CHECK constraint.
      const [saved] = await ownerQuery<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'Service_not_wet_cupping'`,
      );
      await ownerQuery(`ALTER TABLE "Service" DROP CONSTRAINT "Service_not_wet_cupping"`);
      try {
        const hijama = await owner.service.create({
          data: {
            slug: "hijama",
            name: "Hijama",
            description: "x",
            visibilityRule: "NEEDS_APPROVED_PRACTITIONER",
            defaultDurationMinutes: 60,
          },
        });
        await expect(
          approveService(admin.actor, { practitionerId: p.profile.id, serviceId: hijama.id }),
        ).rejects.toThrow(ExcludedServiceError);
        expect(await owner.serviceApproval.count()).toBe(0);
      } finally {
        await ownerQuery(`DELETE FROM "Service" WHERE slug = 'hijama'`);
        // The definition comes from the catalogue (not input): put the constraint back.
        await ownerQuery(
          `ALTER TABLE "Service" ADD CONSTRAINT "Service_not_wet_cupping" ${saved!.def}`,
        );
      }
    });
  });

  describe("eligibility", () => {
    it("explains why each practitioner can or cannot be assigned", async () => {
      const { physio } = await seedCatalogue();
      const { user: adminUser } = await makeUser("ADMIN");
      const rep = await makeUser("REPRESENTATIVE");
      const day = addDays(istDateString(new Date()), 3);
      const approve = (practitionerId: string) =>
        owner.serviceApproval.create({
          data: { practitionerId, serviceId: physio.id, approvedByUserId: adminUser.id },
        });

      const ok = await makePractitioner({ pinCodes: ["110017"] });
      await approve(ok.profile.id);
      const busy = await makePractitioner({ pinCodes: ["110017"] });
      await approve(busy.profile.id);
      const farAway = await makePractitioner({ pinCodes: ["110001"] });
      await approve(farAway.profile.id);
      const expired = await makePractitioner({ pinCodes: ["110017"] });
      await approve(expired.profile.id);
      await owner.credential.create({
        data: {
          practitionerId: expired.profile.id,
          type: "REGISTRATION",
          title: "Registration",
          issuer: "Council",
          expiresAt: dateOnlyToDb(addDays(day, -1)),
          verifiedAt: new Date(),
          verifiedByUserId: adminUser.id,
        },
      });
      const notApproved = await makePractitioner({ pinCodes: ["110017"] });

      const created = await createBookingRequest(
        GUEST,
        bookingInput({ pinCode: "110017", serviceId: physio.id, preferredDate: day }),
      );
      const booking = await owner.booking.findUniqueOrThrow({ where: { id: created.bookingId } });
      await owner.booking.update({
        where: { id: booking.id },
        data: {
          arrivalWindowStart: istWallClockToUtc(day, 10 * 60),
          arrivalWindowEnd: istWallClockToUtc(day, 11 * 60),
        },
      });
      // Another visit for `busy` that ends 15 minutes before (inside the 30 minute buffer).
      const other = await createBookingRequest(
        GUEST,
        bookingInput({ pinCode: "110017", contactMobile: "9876500001", preferredDate: day }),
      );
      await owner.booking.update({
        where: { id: other.bookingId },
        data: {
          status: "CONFIRMED",
          assignedPractitionerId: busy.profile.id,
          arrivalWindowStart: istWallClockToUtc(day, 8 * 60 + 45),
          arrivalWindowEnd: istWallClockToUtc(day, 9 * 60 + 45),
        },
      });

      await expect(getEligiblePractitioners(GUEST, booking.id)).rejects.toThrow(NotFoundError);
      await expect(getEligiblePractitioners(ok.actor, booking.id)).rejects.toThrow(NotFoundError);

      const result = await getEligiblePractitioners(rep.actor, booking.id);
      const byId = new Map(result.map((r) => [r.practitionerId, r]));
      expect(byId.get(ok.profile.id)).toMatchObject({ eligible: true, reasons: [] });
      expect(byId.get(busy.profile.id)!.reasons.map((r) => r.code)).toEqual(["OVERLAPPING_VISIT"]);
      expect(byId.get(farAway.profile.id)!.reasons.map((r) => r.code)).toEqual([
        "DOES_NOT_COVER_PIN",
      ]);
      expect(byId.get(expired.profile.id)!.reasons.map((r) => r.code)).toEqual([
        "CREDENTIAL_EXPIRED",
      ]);
      expect(byId.get(notApproved.profile.id)!.reasons.map((r) => r.code)).toEqual([
        "NOT_APPROVED_FOR_SERVICE",
      ]);
      expect(result[0]!.eligible).toBe(true);

      // Without the customer's sharing consent nobody is eligible.
      await owner.booking.update({
        where: { id: booking.id },
        data: { practitionerShareConsentAt: null, practitionerShareConsentSource: null },
      });
      const noConsent = await getEligiblePractitioners(rep.actor, booking.id);
      expect(noConsent.every((r) => r.reasons.some((x) => x.code === "NO_SHARING_CONSENT"))).toBe(
        true,
      );
    });
  });

  describe("practitioner records and documents", () => {
    it("a practitioner sees only their own record and documents", async () => {
      const { user: adminUser } = await makeUser("ADMIN");
      const admin = {
        kind: "user" as const,
        userId: adminUser.id,
        role: "ADMIN" as const,
        mfa: true,
      };
      const me = await makePractitioner();
      const other = await makePractitioner();
      const mine = await addCredential(admin, {
        practitionerId: me.profile.id,
        type: "QUALIFICATION",
        title: "BPT",
        issuer: "University",
      });
      const theirs = await addCredential(admin, {
        practitionerId: other.profile.id,
        type: "QUALIFICATION",
        title: "BPT",
        issuer: "University",
      });
      await addCredentialDocument(admin, mine.id, pdfFile());
      await addCredentialDocument(admin, theirs.id, pdfFile());

      expect((await getOwnPractitionerRecord(me.actor))!.id).toBe(me.profile.id);
      expect((await getPractitionerRecord(me.actor, me.profile.id)).credentials).toHaveLength(1);
      await expect(getPractitionerRecord(me.actor, other.profile.id)).rejects.toThrow(
        NotFoundError,
      );

      const opened = await openCredentialDocument(me.actor, mine.id, 0, ctx);
      expect(opened.kind).toBe("bytes");
      await expect(openCredentialDocument(me.actor, theirs.id, 0, ctx)).rejects.toThrow(
        NotFoundError,
      );
      const rep = await makeUser("REPRESENTATIVE");
      await expect(openCredentialDocument(rep.actor, mine.id, 0, ctx)).rejects.toThrow(
        NotFoundError,
      );
      await expect(openCredentialDocument(GUEST, mine.id, 0, ctx)).rejects.toThrow(NotFoundError);
      await expect(openCredentialDocument(admin, theirs.id, 0, ctx)).resolves.toMatchObject({
        kind: "bytes",
      });

      // Every successful view is logged; refused views are not served.
      const views = await owner.auditLog.findMany({
        where: { action: "credential.document_view" },
        orderBy: { createdAt: "asc" },
      });
      expect(views.map((v) => v.actorUserId)).toEqual([me.user.id, adminUser.id]);

      // Practitioners change only bio, consent and photo, and cannot add credentials.
      await expect(
        addCredential(me.actor, {
          practitionerId: me.profile.id,
          type: "QUALIFICATION",
          title: "Fake",
          issuer: "Self",
        }),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        updateOwnPractitionerProfile(me.actor, {
          bio: "Ten years of home visits.",
          displayName: "X",
        }),
      ).rejects.toThrow(ValidationError);
      await updateOwnPractitionerProfile(me.actor, { bio: "Ten years of home visits." });
      expect(
        (await owner.practitionerProfile.findUniqueOrThrow({ where: { id: me.profile.id } })).bio,
      ).toBe("Ten years of home visits.");
      await expect(verifyCredential(me.actor, { credentialId: mine.id })).rejects.toThrow(
        ForbiddenError,
      );
    });

    it("rejects a disguised upload and stores real files under random private names", async () => {
      const { user: adminUser } = await makeUser("ADMIN");
      const admin = {
        kind: "user" as const,
        userId: adminUser.id,
        role: "ADMIN" as const,
        mfa: true,
      };
      const p = await makePractitioner();
      const cred = await addCredential(admin, {
        practitionerId: p.profile.id,
        type: "TRAINING",
        title: "Dry cupping training",
        issuer: "Institute",
      });
      const html = new File(["<!doctype html><script>alert(1)</script>"], "certificate.pdf", {
        type: "application/pdf",
      });
      await expect(addCredentialDocument(admin, cred.id, html)).rejects.toThrow(ValidationError);
      await expect(
        uploadPractitionerPhoto(p.actor, p.profile.id, pdfFile("me.pdf")),
      ).rejects.toThrow(ValidationError);
      expect(testObjects.size).toBe(0);

      await addCredentialDocument(admin, cred.id, pdfFile("My Degree (final).pdf"));
      const row = await owner.credential.findUniqueOrThrow({ where: { id: cred.id } });
      expect(row.documentKeys).toHaveLength(1);
      expect(row.documentKeys[0]).toMatch(/^cred\/[a-f0-9]{32}\.pdf$/);
      expect(row.documentKeys[0]).not.toMatch(/degree/i);

      // A practitioner may upload only their own photo.
      const other = await makePractitioner();
      const png = new File(
        [
          new Uint8Array([
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
          ]),
        ],
        "me.png",
        { type: "image/png" },
      );
      await expect(uploadPractitionerPhoto(p.actor, other.profile.id, png)).rejects.toThrow(
        NotFoundError,
      );
      await uploadPractitionerPhoto(p.actor, p.profile.id, png);
      expect(
        (await owner.practitionerProfile.findUniqueOrThrow({ where: { id: p.profile.id } }))
          .photoKey,
      ).toMatch(/^photo\/[a-f0-9]{32}\.png$/);
    });

    it("flags expiring and expired credentials in the scheduled job", async () => {
      const { user: adminUser } = await makeUser("ADMIN");
      const p = await makePractitioner();
      const today = istDateString(new Date());
      const mk = (expires: string, type: "REGISTRATION" | "IDENTITY" = "REGISTRATION") =>
        owner.credential.create({
          data: {
            practitionerId: p.profile.id,
            type,
            title: type,
            issuer: "Council",
            expiresAt: dateOnlyToDb(expires),
            verifiedAt: new Date(),
            verifiedByUserId: adminUser.id,
          },
        });
      const soon = await mk(addDays(today, 20));
      const later = await mk(addDays(today, 90));
      const gone = await mk(addDays(today, -1), "IDENTITY");

      const first = await runCredentialExpiryJob();
      expect(first).toEqual({ warned: 1, lapsed: 1, identityCleared: 1 });
      expect(
        (await owner.credential.findUniqueOrThrow({ where: { id: soon.id } })).expiryWarnedAt,
      ).not.toBeNull();
      expect(
        (await owner.credential.findUniqueOrThrow({ where: { id: later.id } })).expiryWarnedAt,
      ).toBeNull();
      expect(
        (await owner.credential.findUniqueOrThrow({ where: { id: gone.id } })).lapsedAt,
      ).not.toBeNull();
      expect(
        (await owner.practitionerProfile.findUniqueOrThrow({ where: { id: p.profile.id } }))
          .identityVerifiedAt,
      ).toBeNull();
      // Running again changes nothing.
      expect(await runCredentialExpiryJob()).toEqual({ warned: 0, lapsed: 0, identityCleared: 0 });
      const audit = await owner.auditLog.findMany({ where: { actorRole: "SYSTEM" } });
      expect(audit.map((a) => a.action).sort()).toEqual([
        "credential.expiry_warning",
        "credential.lapsed",
      ]);
    });

    it("cannot verify a practitioner without identity and qualification, or without a fresh code", async () => {
      const now = new Date();
      const admin = await signedInAdmin(now);
      const p = await makePractitioner({ verified: false });
      await expect(
        changePractitionerStatus(
          admin.actor,
          { practitionerId: p.profile.id, status: "VERIFIED", totpCode: "000000" },
          ctx,
          now,
        ),
      ).rejects.toThrow(/code/i);
      const later = new Date(now.getTime() + 60_000);
      await owner.practitionerProfile.update({
        where: { id: p.profile.id },
        data: { identityVerifiedAt: null },
      });
      await expect(
        changePractitionerStatus(
          admin.actor,
          {
            practitionerId: p.profile.id,
            status: "VERIFIED",
            totpCode: await totpAt(admin.secret, later),
          },
          ctx,
          later,
        ),
      ).rejects.toThrow(/identity/i);
      await expect(
        changePractitionerStatus(
          admin.actor,
          { practitionerId: p.profile.id, status: "APPLIED" },
          ctx,
        ),
      ).rejects.toThrow(/cannot move/);
    });
  });

  describe("availability", () => {
    it("practitioner (own only), representative and admin can edit, and every change is audit-logged", async () => {
      const me = await makePractitioner();
      const other = await makePractitioner();
      const rep = await makeUser("REPRESENTATIVE");
      const customer = await makeUser("CUSTOMER");

      const rule = await addWeeklyRule(me.actor, {
        practitionerId: me.profile.id,
        weekday: "1",
        start: "09:00",
        end: "13:00",
      });
      await expect(
        addWeeklyRule(me.actor, {
          practitionerId: other.profile.id,
          weekday: "1",
          start: "09:00",
          end: "13:00",
        }),
      ).rejects.toThrow(NotFoundError);
      await expect(getAvailability(me.actor, other.profile.id)).rejects.toThrow(NotFoundError);
      await expect(getAvailability(customer.actor, me.profile.id)).rejects.toThrow(NotFoundError);
      await expect(
        addWeeklyRule(me.actor, {
          practitionerId: me.profile.id,
          weekday: "1",
          start: "13:00",
          end: "09:00",
        }),
      ).rejects.toThrow(ValidationError);

      await addAvailabilityException(rep.actor, {
        practitionerId: me.profile.id,
        date: addDays(istDateString(new Date()), 7),
        kind: "UNAVAILABLE",
        start: "",
        end: "",
      });
      await removeWeeklyRule(rep.actor, { id: rule.id });
      const av = await getAvailability(me.actor, me.profile.id);
      expect(av.rules).toHaveLength(0);
      expect(av.exceptions).toHaveLength(1);

      const audit = await owner.auditLog.findMany({
        where: { action: { startsWith: "availability." } },
        orderBy: { createdAt: "asc" },
      });
      expect(audit.map((a) => [a.action, a.actorUserId, a.actorRole])).toEqual([
        ["availability.rule_add", me.user.id, "PRACTITIONER"],
        ["availability.exception_add", rep.user.id, "REPRESENTATIVE"],
        ["availability.rule_remove", rep.user.id, "REPRESENTATIVE"],
      ]);
      expect(audit[0]!.metadata).toMatchObject({ weekday: 1, startMinute: 540, endMinute: 780 });
    });
  });

  describe("coverage areas", () => {
    it("imports a CSV after a preview, stores formulas as inert text, and refuses bad files", async () => {
      const { actor } = await makeUser("ADMIN");
      const rep = await makeUser("REPRESENTATIVE");
      const csv = [
        "pin_code,locality,city_or_district",
        "110017,Malviya Nagar,South Delhi",
        '122002,"=HYPERLINK(""http://example.invalid"")",Gurugram',
      ].join("\n");

      await expect(previewCoverageImport(rep.actor, csv)).rejects.toThrow(ForbiddenError);
      await expect(importCoverageCsv(rep.actor, csv)).rejects.toThrow(ForbiddenError);

      const preview = await previewCoverageImport(actor, csv);
      expect(preview.canImport).toBe(true);
      expect(preview.counts.NEW).toBe(2);
      expect(await owner.coverageArea.count()).toBe(0); // preview saves nothing

      await importCoverageCsv(actor, csv);
      const stored = await owner.coverageArea.findUniqueOrThrow({ where: { pinCode: "122002" } });
      expect(stored.locality).toBe('\'=HYPERLINK("http://example.invalid")');
      expect(await checkCoverage("110017")).toEqual({ covered: true, locality: "Malviya Nagar" });

      const bad = `${csv}\n011001,Bad,Row\n110017,Duplicate,Row`;
      const badPreview = await previewCoverageImport(actor, bad);
      expect(badPreview.canImport).toBe(false);
      expect(badPreview.errors.map((e) => e.line)).toEqual([4, 5]);
      await expect(importCoverageCsv(actor, bad)).rejects.toThrow(ValidationError);
      expect(await owner.coverageArea.count()).toBe(2);
    });

    it("adds, deactivates and searches single pin codes", async () => {
      const { actor } = await makeUser("ADMIN");
      const area = await addCoverageArea(actor, {
        pinCode: "110017",
        locality: "Malviya Nagar",
        district: "South Delhi",
      });
      await addCoverageArea(actor, {
        pinCode: "122002",
        locality: "DLF Phase 1",
        district: "Gurugram",
      });
      await expect(
        addCoverageArea(actor, { pinCode: "011001", locality: "X", district: "Y" }),
      ).rejects.toThrow(ValidationError);

      expect((await searchCoverage(actor, { q: "1100" })).items.map((i) => i.pinCode)).toEqual([
        "110017",
      ]);
      expect((await searchCoverage(actor, { q: "guru" })).items.map((i) => i.pinCode)).toEqual([
        "122002",
      ]);

      await setCoverageAreaActive(actor, { id: area.id, active: "false" });
      expect(await checkCoverage("110017")).toEqual({ covered: false, locality: null });
      expect((await searchCoverage(actor, { status: "inactive" })).total).toBe(1);
      await expect(
        createBookingRequest(GUEST, bookingInput({ pinCode: "110017" })),
      ).rejects.toThrow(/do not cover/);
    });
  });
});
