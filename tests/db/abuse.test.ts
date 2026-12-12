/**
 * Part 14: abuse tests for the findings of the security audit
 * (docs/SECURITY_AUDIT.md). Each test calls the repositories the way a forged
 * request would. The wider abuse list (lockout, session fixation, guessing
 * other people's bookings, role boundaries, visibility window, forged
 * transitions, charges) is covered by the other files in tests/db; the audit
 * document maps each item to its test.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { testOutbox } from "@/lib/providers/email";
import { GUEST } from "@/server/authz/actor";
import { ExcludedServiceError } from "@/server/errors";
import { listDataRequests } from "@/server/repositories/adminData";
import { clearRateLimitHits } from "@/server/repositories/rateLimitStore";
import { createService, setServiceActive, updateService } from "@/server/repositories/services";
import { changePassword } from "@/server/repositories/accounts";
import { login, resolveSession } from "@/server/repositories/sessions";
import { NO_CONTEXT } from "@/server/requestContext";
import { RateLimitedError } from "@/server/security/rateLimit";
import { createBookingRequest } from "@/server/services/bookingService";
import { sendAccountDataRequest } from "@/server/services/customerVisitService";

import { ctx, makeAccount, PASSWORD } from "./authHelpers";
import {
  bookingInput,
  dbAvailable,
  makeCoverage,
  makeService,
  makeUser,
  owner,
  resetDb,
} from "./helpers";

const base = {
  slug: "cupping-therapy",
  name: "Cupping therapy",
  description: "Test",
  visibilityRule: "NEEDS_APPROVED_PRACTITIONER",
  defaultDurationMinutes: 45,
};

/** Names an ADMIN could type to slip wet cupping past the first version of the guard. */
const DISGUISED = [
  "Wet.Cupping",
  "Wet/Cupping",
  "Cupping (wet)",
  "Wet and dry cupping",
  "Wet‍cupping",
  "Wеt cupping",
  "H.i.j.a.m.a",
  "حجامة",
  "हिजामा",
];

describe.runIf(dbAvailable)("abuse: wet cupping disguised as another name (F-01)", () => {
  beforeEach(resetDb);

  it.each(DISGUISED)("the service layer refuses to create %j", async (name) => {
    const { actor } = await makeUser("ADMIN");
    await expect(createService(actor, { ...base, name })).rejects.toThrow(ExcludedServiceError);
    expect(await owner.service.count()).toBe(0);
  });

  it.each(DISGUISED)("the service layer refuses to rename a service to %j", async (name) => {
    const { actor } = await makeUser("ADMIN");
    const s = await createService(actor, base);
    await expect(updateService(actor, s.id, { name })).rejects.toThrow(ExcludedServiceError);
    await expect(setServiceActive(actor, s.id, true)).resolves.toMatchObject({ isActive: true });
    expect((await owner.service.findUniqueOrThrow({ where: { id: s.id } })).name).toBe(base.name);
  });

  it.each(DISGUISED)("the database refuses to hold %j even without the app", async (name) => {
    await expect(
      owner.service.create({ data: { ...base, name, visibilityRule: "ALWAYS" } }),
    ).rejects.toThrow(/Service_not_wet_cupping/);
  });

  it("dry cupping and ordinary services are still accepted", async () => {
    const { actor } = await makeUser("ADMIN");
    await createService(actor, { ...base, name: "Dry cupping therapy", slug: "dry-cupping" });
    await createService(actor, { ...base, name: "Wet heat therapy", slug: "wet-heat" });
    expect(await owner.service.count()).toBe(2);
  });
});

describe.runIf(dbAvailable)(
  "abuse: guessing the current password with a stolen session (F-02)",
  () => {
    beforeEach(async () => {
      await resetDb();
      await clearRateLimitHits();
    });

    it("stops after 5 attempts in 15 minutes, even with the right password", async () => {
      const { email } = await makeAccount("CUSTOMER");
      const signedIn = await login({ email, password: PASSWORD }, ctx);
      if (!signedIn.ok) throw new Error("login failed");
      const session = await resolveSession(signedIn.token);
      if (!session) throw new Error("no session");
      for (let i = 0; i < 5; i += 1) {
        const res = await changePassword(
          session,
          { currentPassword: `wrong guess ${i}`, password: "another calm phrase 7" },
          ctx,
        );
        expect(res.ok).toBe(false);
      }
      await expect(
        changePassword(
          session,
          { currentPassword: PASSWORD, password: "another calm phrase 7" },
          ctx,
        ),
      ).rejects.toThrow(RateLimitedError);
      // The password did not change.
      expect((await login({ email, password: PASSWORD }, ctx)).ok).toBe(true);
    });
  },
);

describe.runIf(dbAvailable)("privacy features (Part 14 verification)", () => {
  beforeEach(async () => {
    await resetDb();
    await clearRateLimitHits();
  });

  it("records a consent row for every consent given, and sends no automated message", async () => {
    await makeCoverage("110001");
    const service = await makeService("physiotherapy-home-visit");
    const before = testOutbox.length;
    const created = await createBookingRequest(
      GUEST,
      bookingInput({
        serviceId: service.id,
        bookingFor: "SOMEONE_ELSE",
        patientName: "Riya Test",
        patientAgeBand: "UNDER_18",
        guardianDeclaration: true,
      }),
    );
    const consents = await owner.consentRecord.findMany({
      where: { bookingId: created.bookingId },
    });
    expect(consents.map((c) => c.type).sort()).toEqual(
      [
        "CHARGE_RULES",
        "CONTACT",
        "EMERGENCY_ACK",
        "GUARDIAN_DECLARATION",
        "PRACTITIONER_SHARE",
        "PRIVACY_NOTICE",
      ].sort(),
    );
    expect(consents.every((c) => c.policyVersion.length > 0 && c.source === "FORM")).toBe(true);
    // No email, SMS or WhatsApp goes to the customer: the team calls them.
    expect(testOutbox.length).toBe(before);
  });

  it("export, correction, deletion and withdrawal requests all reach the admin inbox", async () => {
    const c = await makeUser("CUSTOMER");
    await owner.user.update({ where: { id: c.user.id }, data: { emailVerifiedAt: new Date() } });
    for (const type of ["EXPORT", "CORRECTION", "DELETE", "WITHDRAW_CONTACT"]) {
      await sendAccountDataRequest(c.actor, {
        type,
        details: "Please check the spelling of my name",
      });
    }
    const admin = await makeUser("ADMIN");
    const inbox = await listDataRequests(admin.actor, NO_CONTEXT);
    expect(inbox.map((r) => r.type).sort()).toEqual(
      ["CORRECTION", "DELETE", "EXPORT", "WITHDRAW_CONTACT"].sort(),
    );
    expect(await owner.staffTask.count({ where: { type: "DATA_REQUEST", status: "OPEN" } })).toBe(
      4,
    );
    // A representative cannot open the inbox.
    const rep = await makeUser("REPRESENTATIVE");
    await expect(listDataRequests(rep.actor, NO_CONTEXT)).rejects.toThrow();
  });
});
