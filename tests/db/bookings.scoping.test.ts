import { beforeEach, describe, expect, it } from "vitest";

import { GUEST } from "@/server/authz/actor";
import { ForbiddenError, OutOfCoverageError, ValidationError } from "@/server/errors";
import {
  createBookingRequest,
  getBookingForCustomer,
  getBookingForGuest,
  getBookingForPractitioner,
  getBookingForStaff,
  listBookingsForCustomer,
  listBookingsForPractitioner,
} from "@/server/repositories/bookings";

import {
  bookingInput,
  dbAvailable,
  makeCoverage,
  makePractitioner,
  makeService,
  makeUser,
  owner,
  ownerQuery,
  resetDb,
} from "./helpers";

const H = 60 * 60 * 1000;

describe.runIf(dbAvailable)("booking repository scoping", () => {
  beforeEach(async () => {
    await resetDb();
    await makeCoverage("110001");
  });

  describe("creation", () => {
    it("stores sensitive fields encrypted and returns a guest token once", async () => {
      const res = await createBookingRequest(GUEST, bookingInput());
      expect(res.status).toBe("REQUEST_RECEIVED");
      expect(res.reference).toMatch(/^SOM-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
      expect(res.guestAccessToken).toBeTruthy();

      const [raw] = await ownerQuery<Record<string, unknown>>(
        `SELECT * FROM "Booking" WHERE id = $1`,
        [res.bookingId],
      );
      const dump = JSON.stringify(raw);
      for (const secret of ["House 12", "Knee pain", "ring twice", "Knee surgery", "test park"]) {
        expect(dump).not.toContain(secret);
      }
      expect(raw!.guestAccessTokenHash).not.toBe(res.guestAccessToken);
      expect(raw!.pinCode).toBe("110001");
      expect(raw!.contactMobileE164).toBe("+919876543210");

      const events = await owner.bookingEvent.findMany({ where: { bookingId: res.bookingId } });
      expect(events.map((e) => e.type)).toEqual(["CREATED"]);
      const consents = await owner.consentRecord.findMany({ where: { bookingId: res.bookingId } });
      expect(consents.map((c) => c.type).sort()).toEqual(
        ["CHARGE_RULES", "CONTACT", "EMERGENCY_ACK", "PRACTITIONER_SHARE", "PRIVACY_NOTICE"].sort(),
      );
    });

    it("refuses pin codes outside active coverage", async () => {
      await makeCoverage("110002", false);
      await expect(
        createBookingRequest(GUEST, bookingInput({ pinCode: "122001" })),
      ).rejects.toThrow(OutOfCoverageError);
      await expect(
        createBookingRequest(GUEST, bookingInput({ pinCode: "110002" })),
      ).rejects.toThrow(OutOfCoverageError);
    });

    it("rejects unknown keys and client-sent status or ids", async () => {
      await expect(
        createBookingRequest(GUEST, { ...bookingInput(), status: "CONFIRMED" }),
      ).rejects.toThrow(ValidationError);
      await expect(
        createBookingRequest(GUEST, {
          ...bookingInput(),
          userId: "00000000-0000-4000-8000-000000000000",
        }),
      ).rejects.toThrow(ValidationError);
    });

    it("refuses services that are not publicly offered", async () => {
      const chiro = await makeService("chiropractic-care", "NEEDS_APPROVED_PRACTITIONER");
      await expect(
        createBookingRequest(GUEST, bookingInput({ serviceId: chiro.id })),
      ).rejects.toThrow(ValidationError);
      const physio = await makeService("physiotherapy-home-visit");
      await expect(
        createBookingRequest(GUEST, bookingInput({ serviceId: physio.id })),
      ).resolves.toBeTruthy();
    });

    it("flags free text asking for wet cupping, without promising it", async () => {
      const res = await createBookingRequest(
        GUEST,
        bookingInput({ concernText: "I would like wet-cupping (hijama) please" }),
      );
      const b = await owner.booking.findUniqueOrThrow({ where: { id: res.bookingId } });
      expect(b.serviceNotOffered).toBe(true);
      expect(b.status).toBe("REQUEST_RECEIVED");
      expect(
        await owner.staffTask.count({ where: { bookingId: b.id, type: "SERVICE_NOT_OFFERED" } }),
      ).toBe(1);
    });

    it("marks a possible duplicate from the same mobile", async () => {
      await createBookingRequest(GUEST, bookingInput());
      const second = await createBookingRequest(GUEST, bookingInput());
      const b = await owner.booking.findUniqueOrThrow({ where: { id: second.bookingId } });
      expect(b.possibleDuplicate).toBe(true);
    });

    it("does not let staff use the customer form path", async () => {
      const { actor } = await makeUser("REPRESENTATIVE");
      await expect(createBookingRequest(actor, bookingInput())).rejects.toThrow(ForbiddenError);
    });
  });

  describe("guests", () => {
    it("can read their booking only with the right reference and token", async () => {
      const a = await createBookingRequest(GUEST, bookingInput());
      const b = await createBookingRequest(GUEST, bookingInput({ contactMobile: "9123456780" }));

      const ok = await getBookingForGuest(GUEST, a.reference, a.guestAccessToken);
      expect(ok?.id).toBe(a.bookingId);
      // The guest view carries no address or health text.
      expect(JSON.stringify(ok)).not.toContain("House 12");
      expect(ok).not.toHaveProperty("addressLine");
      expect(ok).not.toHaveProperty("concernText");

      expect(await getBookingForGuest(GUEST, a.reference, b.guestAccessToken)).toBeNull();
      expect(await getBookingForGuest(GUEST, b.reference, a.guestAccessToken)).toBeNull();
      expect(await getBookingForGuest(GUEST, a.reference, "")).toBeNull();
      expect(await getBookingForGuest(GUEST, a.reference, undefined)).toBeNull();
    });

    it("cannot use customer or staff functions", async () => {
      const a = await createBookingRequest(GUEST, bookingInput());
      await expect(getBookingForCustomer(GUEST, a.bookingId)).rejects.toThrow(ForbiddenError);
      await expect(getBookingForStaff(GUEST, a.bookingId)).rejects.toThrow(ForbiddenError);
      await expect(getBookingForPractitioner(GUEST, a.bookingId)).rejects.toThrow(ForbiddenError);
    });
  });

  describe("customers", () => {
    it("cannot read another customer's booking", async () => {
      const alice = await makeUser("CUSTOMER");
      const bob = await makeUser("CUSTOMER");
      const a = await createBookingRequest(alice.actor, bookingInput());
      const guestBooking = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "9000000001" }),
      );

      const own = await getBookingForCustomer(alice.actor, a.bookingId);
      expect(own?.addressLine).toBe("House 12, Test Street");
      expect(own?.concernText).toBe("Knee pain for three months");
      expect(own).not.toHaveProperty("addressLineEnc");
      expect(own).not.toHaveProperty("guestAccessTokenHash");

      expect(await getBookingForCustomer(bob.actor, a.bookingId)).toBeNull();
      expect(await getBookingForCustomer(bob.actor, guestBooking.bookingId)).toBeNull();
      expect(await getBookingForCustomer(bob.actor, "not-a-uuid")).toBeNull();
      expect(await listBookingsForCustomer(bob.actor)).toEqual([]);
      expect((await listBookingsForCustomer(alice.actor)).map((b) => b.id)).toEqual([a.bookingId]);
    });

    it("cannot use practitioner or staff functions", async () => {
      const alice = await makeUser("CUSTOMER");
      const a = await createBookingRequest(alice.actor, bookingInput());
      await expect(getBookingForStaff(alice.actor, a.bookingId)).rejects.toThrow(ForbiddenError);
      await expect(getBookingForPractitioner(alice.actor, a.bookingId)).rejects.toThrow(
        ForbiddenError,
      );
    });
  });

  describe("practitioners", () => {
    async function confirmedBookingFor(practitionerId: string, windowStart: Date, consent = true) {
      const res = await createBookingRequest(
        GUEST,
        bookingInput({
          practitionerShareConsent: consent,
          contactMobile: `9${String(Math.random()).slice(2, 11).padEnd(9, "0")}`,
        }),
      );
      await owner.booking.update({
        where: { id: res.bookingId },
        data: {
          status: "CONFIRMED",
          assignedPractitionerId: practitionerId,
          arrivalWindowStart: windowStart,
          arrivalWindowEnd: new Date(windowStart.getTime() + 2 * H),
          quotedFeePaise: 80000,
          customerAcceptedAt: new Date(),
          customerAcceptedPractitionerId: practitionerId,
          confirmedAt: new Date(),
        },
      });
      return res.bookingId;
    }

    it("cannot read a booking they are not assigned to", async () => {
      const p1 = await makePractitioner();
      const p2 = await makePractitioner();
      const start = new Date(Date.now() + 2 * H);
      const id = await confirmedBookingFor(p1.profile.id, start);

      expect(await getBookingForPractitioner(p2.actor, id)).toBeNull();
      expect(await listBookingsForPractitioner(p2.actor)).toEqual([]);
      expect((await getBookingForPractitioner(p1.actor, id))?.id).toBe(id);
    });

    it("sees nothing before practitioner-sharing consent", async () => {
      const p = await makePractitioner();
      const id = await confirmedBookingFor(p.profile.id, new Date(Date.now() + 2 * H), false);
      expect(await getBookingForPractitioner(p.actor, id)).toBeNull();
      expect(await listBookingsForPractitioner(p.actor)).toEqual([]);
    });

    it("sees visit details only inside the visibility window, and each view is audited", async () => {
      const p = await makePractitioner();
      const start = new Date("2027-02-01T04:30:00Z");
      const id = await confirmedBookingFor(p.profile.id, start);

      const before = await getBookingForPractitioner(
        p.actor,
        id,
        new Date(start.getTime() - 25 * H),
      );
      expect(before?.visitDetails).toBeNull();
      expect(before?.serviceName).toBeNull();
      expect(JSON.stringify(before)).not.toContain("House 12");
      expect(JSON.stringify(before)).not.toContain("9876");
      expect(await owner.auditLog.count()).toBe(0);

      const inside = await getBookingForPractitioner(
        p.actor,
        id,
        new Date(start.getTime() - 23 * H),
      );
      expect(inside?.visitDetails?.addressLine).toBe("House 12, Test Street");
      expect(inside?.visitDetails?.contactMobileE164).toMatch(/^\+91[6-9]\d{9}$/);
      expect(inside?.visitDetails?.existingCondition).toBe("Knee surgery in 2024");
      const audits = await owner.auditLog.findMany();
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "booking.view_contact",
        targetId: id,
        actorUserId: p.user.id,
        actorRole: "PRACTITIONER",
      });

      const after = await getBookingForPractitioner(
        p.actor,
        id,
        new Date(start.getTime() + 15 * H),
      );
      expect(after?.visitDetails).toBeNull();
    });

    it("follows the visibility settings stored in the database", async () => {
      const p = await makePractitioner();
      const start = new Date("2027-02-01T04:30:00Z");
      const id = await confirmedBookingFor(p.profile.id, start);
      await owner.setting.create({ data: { key: "visibilityHoursBefore", value: 2 } });
      const at3h = await getBookingForPractitioner(p.actor, id, new Date(start.getTime() - 3 * H));
      expect(at3h?.visitDetails).toBeNull();
      const at1h = await getBookingForPractitioner(p.actor, id, new Date(start.getTime() - 1 * H));
      expect(at1h?.visitDetails).not.toBeNull();
    });

    it("loses access when re-assigned", async () => {
      const p1 = await makePractitioner();
      const p2 = await makePractitioner();
      const start = new Date(Date.now() + 2 * H);
      const id = await confirmedBookingFor(p1.profile.id, start);
      await owner.booking.update({
        where: { id },
        data: { assignedPractitionerId: p2.profile.id },
      });
      expect(await getBookingForPractitioner(p1.actor, id)).toBeNull();
    });

    it("is refused when not verified or the account is suspended", async () => {
      const unverified = await makePractitioner({ verified: false });
      const suspended = await makePractitioner({ userStatus: "SUSPENDED" });
      await expect(listBookingsForPractitioner(unverified.actor)).rejects.toThrow(ForbiddenError);
      await expect(listBookingsForPractitioner(suspended.actor)).rejects.toThrow(ForbiddenError);
    });
  });

  describe("operations staff", () => {
    it("can read any booking and every read is audited", async () => {
      const rep = await makeUser("REPRESENTATIVE");
      const res = await createBookingRequest(GUEST, bookingInput());
      const dto = await getBookingForStaff(rep.actor, res.bookingId, { requestId: "req-1" });
      expect(dto?.addressLine).toBe("House 12, Test Street");
      expect(dto).not.toHaveProperty("guestAccessTokenHash");
      expect(dto).not.toHaveProperty("addressLineEnc");
      const audit = await owner.auditLog.findFirstOrThrow();
      expect(audit).toMatchObject({
        action: "booking.view_contact",
        targetId: res.bookingId,
        requestId: "req-1",
      });
      expect(JSON.stringify(audit.metadata)).not.toContain("House");
    });
  });
});
