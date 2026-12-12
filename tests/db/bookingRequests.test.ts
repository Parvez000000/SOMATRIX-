/**
 * Part 6: visit requests, guest tracking and change requests, against a real
 * PostgreSQL database.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { env } from "@/lib/env";
import { createTrackingGrant } from "@/lib/security/trackingGrant";
import { clearRateLimitHits } from "@/server/repositories/rateLimitStore";
import { GUEST } from "@/server/authz/actor";
import { NotFoundError, OutOfCoverageError, ValidationError } from "@/server/errors";
import {
  ChangeNotAllowedError,
  getTrackingForCustomer,
  listTrackingForCustomer,
  MAX_OPEN_REQUESTS_PER_MOBILE,
  TooManyOpenRequestsError,
} from "@/server/repositories/bookings";
import {
  createBookingRequest,
  getTrackingWithGrant,
  lookUpBookingForTracking,
  requestBookingChange,
} from "@/server/services/bookingService";

import {
  bookingInput,
  dateInDays,
  dbAvailable,
  makeCoverage,
  makePractitioner,
  makeService,
  makeUser,
  owner,
  resetDb,
} from "./helpers";

/** Every sensitive value bookingInput() and the extras below type in. */
const SENSITIVE = [
  "House 12",
  "Test Street",
  "test park",
  "ring twice",
  "Knee pain",
  "Knee surgery",
  "Wheelchair user",
  "Asha Test",
  "9876543210",
  "Test locality",
  "110001",
];

function grantFor(bookingId: string): string {
  return createTrackingGrant(env.SESSION_SECRET, bookingId).value;
}

async function verifiedCustomer() {
  const c = await makeUser("CUSTOMER");
  await owner.user.update({ where: { id: c.user.id }, data: { emailVerifiedAt: new Date() } });
  return c;
}

describe.runIf(dbAvailable)("visit requests (Part 6)", () => {
  let physioId: string;

  beforeEach(async () => {
    await resetDb();
    await makeCoverage("110001");
    physioId = (await makeService("physiotherapy-home-visit")).id;
  });

  describe("creation", () => {
    it("refuses pin codes outside the coverage list", async () => {
      await makeCoverage("110002", false);
      for (const pin of ["122001", "110002"]) {
        await expect(createBookingRequest(GUEST, bookingInput({ pinCode: pin }))).rejects.toThrow(
          OutOfCoverageError,
        );
      }
      expect(await owner.booking.count()).toBe(0);
    });

    it("refuses a hidden or unknown service id even if the client posts it", async () => {
      const hidden = await makeService("chiropractic-care", "NEEDS_APPROVED_PRACTITIONER");
      const inactive = await owner.service.update({
        where: { id: (await makeService("dry-cupping-therapy")).id },
        data: { isActive: false },
      });
      for (const serviceId of [hidden.id, inactive.id, "00000000-0000-4000-8000-000000000000"]) {
        await expect(createBookingRequest(GUEST, bookingInput({ serviceId }))).rejects.toThrow(
          ValidationError,
        );
      }
      expect(await owner.booking.count()).toBe(0);
    });

    it("cannot be pointed at a wet cupping service: the database refuses to hold one", async () => {
      await expect(
        owner.service.create({
          data: {
            slug: "wet-cupping",
            name: "Wet cupping",
            description: "x",
            visibilityRule: "ALWAYS",
            isActive: true,
            defaultDurationMinutes: 60,
          },
        }),
      ).rejects.toThrow();
    });

    it("records the request as Request received with an event and versioned consents", async () => {
      const res = await createBookingRequest(GUEST, bookingInput({ serviceId: physioId }));
      const b = await owner.booking.findUniqueOrThrow({ where: { id: res.bookingId } });
      expect(b.status).toBe("REQUEST_RECEIVED");
      expect(b.userId).toBeNull();
      const events = await owner.bookingEvent.findMany({ where: { bookingId: b.id } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: "CREATED", toStatus: "REQUEST_RECEIVED" });
      const consents = await owner.consentRecord.findMany({ where: { bookingId: b.id } });
      expect(consents.every((c) => c.policyVersion.length > 0 && c.source === "FORM")).toBe(true);
    });

    it("leaves practitioner-sharing consent for the call when unticked", async () => {
      const res = await createBookingRequest(
        GUEST,
        bookingInput({ practitionerShareConsent: false }),
      );
      const b = await owner.booking.findUniqueOrThrow({ where: { id: res.bookingId } });
      expect(b.practitionerShareConsentAt).toBeNull();
      expect(
        await owner.consentRecord.count({ where: { bookingId: b.id, type: "PRACTITIONER_SHARE" } }),
      ).toBe(0);
    });

    it("needs the guardian declaration for someone under 18, and records it", async () => {
      await expect(
        createBookingRequest(GUEST, bookingInput({ patientAgeBand: "UNDER_18" })),
      ).rejects.toThrow(ValidationError);
      const res = await createBookingRequest(
        GUEST,
        bookingInput({ patientAgeBand: "UNDER_18", guardianDeclaration: true }),
      );
      expect(
        await owner.consentRecord.count({
          where: { bookingId: res.bookingId, type: "GUARDIAN_DECLARATION" },
        }),
      ).toBe(1);
    });

    it(`allows at most ${MAX_OPEN_REQUESTS_PER_MOBILE} open requests per mobile number`, async () => {
      const ids: string[] = [];
      for (let i = 0; i < MAX_OPEN_REQUESTS_PER_MOBILE; i++) {
        ids.push((await createBookingRequest(GUEST, bookingInput())).bookingId);
      }
      // The Part 11 rate limit (3 a day per mobile) would refuse first; this
      // test is about the open-request rule, so forget the attempts.
      await clearRateLimitHits();
      await expect(createBookingRequest(GUEST, bookingInput())).rejects.toThrow(
        TooManyOpenRequestsError,
      );
      // Another number is not affected.
      await expect(
        createBookingRequest(GUEST, bookingInput({ contactMobile: "9123456780" })),
      ).resolves.toBeTruthy();
      // Once one is closed, a new one is accepted.
      await owner.booking.update({ where: { id: ids[0] }, data: { status: "CANCELLED" } });
      await expect(createBookingRequest(GUEST, bookingInput())).resolves.toBeTruthy();
    });

    it("lets a signed-in customer send a request linked to their account; staff cannot", async () => {
      const alice = await makeUser("CUSTOMER");
      const res = await createBookingRequest(alice.actor, bookingInput());
      const b = await owner.booking.findUniqueOrThrow({ where: { id: res.bookingId } });
      expect(b.userId).toBe(alice.user.id);
      const rep = await makeUser("REPRESENTATIVE");
      await expect(createBookingRequest(rep.actor, bookingInput())).rejects.toThrow();
    });
  });

  describe("flags (alert staff, never reject)", () => {
    it("possibleDuplicate: same mobile and service within 24 hours", async () => {
      const t0 = new Date();
      await createBookingRequest(GUEST, bookingInput({ serviceId: physioId }), { now: t0 });
      const same = await createBookingRequest(GUEST, bookingInput({ serviceId: physioId }), {
        now: new Date(t0.getTime() + 60_000),
      });
      const notSure = await createBookingRequest(GUEST, bookingInput(), {
        now: new Date(t0.getTime() + 120_000),
      });
      const flags = await owner.booking.findMany({
        where: { id: { in: [same.bookingId, notSure.bookingId] } },
        select: { id: true, possibleDuplicate: true },
      });
      expect(flags.find((f) => f.id === same.bookingId)?.possibleDuplicate).toBe(true);
      expect(flags.find((f) => f.id === notSure.bookingId)?.possibleDuplicate).toBe(false);
    });

    it("possibleDuplicate is not set after 24 hours", async () => {
      const first = await createBookingRequest(GUEST, bookingInput({ serviceId: physioId }));
      await owner.booking.update({
        where: { id: first.bookingId },
        data: { createdAt: new Date(Date.now() - 25 * 3_600_000) },
      });
      const later = await createBookingRequest(GUEST, bookingInput({ serviceId: physioId }));
      const b = await owner.booking.findUniqueOrThrow({ where: { id: later.bookingId } });
      expect(b.possibleDuplicate).toBe(false);
    });

    it("possibleUrgent uses the keyword list from settings", async () => {
      const urgent = await createBookingRequest(
        GUEST,
        bookingInput({ concernText: "My father has chest pain" }),
      );
      const calm = await createBookingRequest(GUEST, bookingInput({ contactMobile: "9123456780" }));
      await owner.setting.create({ data: { key: "urgentKeywords", value: ["fainted"] } });
      const custom = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "9000000002", existingCondition: "She fainted yesterday" }),
      );
      const rows = await owner.booking.findMany({ select: { id: true, possibleUrgent: true } });
      const flag = (id: string) => rows.find((r) => r.id === id)?.possibleUrgent;
      expect(flag(urgent.bookingId)).toBe(true);
      expect(flag(calm.bookingId)).toBe(false);
      expect(flag(custom.bookingId)).toBe(true);
      const b = await owner.booking.findUniqueOrThrow({ where: { id: urgent.bookingId } });
      expect(b.status).toBe("REQUEST_RECEIVED");
    });

    it("serviceNotOffered: wet cupping or an unlisted service in free text", async () => {
      await makeService("chiropractic-care", "NEEDS_APPROVED_PRACTITIONER");
      const wet = await createBookingRequest(
        GUEST,
        bookingInput({ concernText: "Do you do hijama?" }),
      );
      const chiro = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "9123456780", concernText: "I need chiropractic care" }),
      );
      const plain = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "9000000002" }),
      );
      const rows = await owner.booking.findMany({ select: { id: true, serviceNotOffered: true } });
      const flag = (id: string) => rows.find((r) => r.id === id)?.serviceNotOffered;
      expect(flag(wet.bookingId)).toBe(true);
      expect(flag(chiro.bookingId)).toBe(true);
      expect(flag(plain.bookingId)).toBe(false);
      expect(await owner.staffTask.count({ where: { type: "SERVICE_NOT_OFFERED" } })).toBe(2);
    });
  });

  describe("guest tracking", () => {
    it("finds a request only with its reference AND its mobile number", async () => {
      const a = await createBookingRequest(GUEST, bookingInput());
      const b = await createBookingRequest(GUEST, bookingInput({ contactMobile: "9123456780" }));

      expect(await lookUpBookingForTracking(a.reference, "+91 98765 43210")).toBe(a.bookingId);
      expect(await lookUpBookingForTracking(a.reference.toLowerCase(), "09876543210")).toBe(
        a.bookingId,
      );

      // Another guest's mobile, a guessed code, junk: all the same null.
      const misses = await Promise.all([
        lookUpBookingForTracking(a.reference, "9123456780"),
        lookUpBookingForTracking(b.reference, "9876543210"),
        lookUpBookingForTracking("SOM-ABCDE-12345", "9876543210"),
        lookUpBookingForTracking("SOM-", "9876543210"),
        lookUpBookingForTracking(a.reference, "not a number"),
        lookUpBookingForTracking(undefined, undefined),
        lookUpBookingForTracking({ in: [a.reference] }, ["9876543210"]),
      ]);
      expect(misses).toEqual(misses.map(() => null));
    });

    it("shows nothing without a valid grant for that booking", async () => {
      await createBookingRequest(GUEST, bookingInput());
      expect(await getTrackingWithGrant(null)).toBeNull();
      expect(await getTrackingWithGrant("forged.123.abc")).toBeNull();
      expect(
        await getTrackingWithGrant(grantFor("00000000-0000-4000-8000-000000000000")),
      ).toBeNull();
    });

    it("never returns the address, contact details or health text", async () => {
      const res = await createBookingRequest(
        GUEST,
        bookingInput({ serviceId: physioId, accessibilityNeeds: "Wheelchair user" }),
      );
      const { profile } = await makePractitioner();
      await owner.booking.update({
        where: { id: res.bookingId },
        data: {
          status: "CONFIRMED",
          assignedPractitionerId: profile.id,
          arrivalWindowStart: new Date(Date.now() + 86_400_000),
          arrivalWindowEnd: new Date(Date.now() + 90_000_000),
          quotedFeePaise: 80000,
        },
      });
      const view = await getTrackingWithGrant(grantFor(res.bookingId));
      expect(view).not.toBeNull();
      const dump = JSON.stringify(view);
      for (const secret of SENSITIVE) expect(dump).not.toContain(secret);
      expect(Object.keys(view!).sort()).toEqual(
        [
          "afterVisit",
          "canRequestChange",
          "chargeIfCancelPaise",
          "chargeIfReschedulePaise",
          "createdAt",
          "id",
          "openChangeRequests",
          "pendingCharges",
          "practitioner",
          "preferredDate",
          "preferredTimeSlot",
          "reference",
          "serviceName",
          "status",
          "timeFlexible",
          "timeline",
          "visit",
        ].sort(),
      );
      expect(view!.visit).toMatchObject({ quotedFeePaise: 80000 });
      expect(view!.chargeIfCancelPaise).toBe(10000);
    });

    it("shows the practitioner from Practitioner assigned and visit details only from Confirmed", async () => {
      const res = await createBookingRequest(GUEST, bookingInput({ serviceId: physioId }));
      const { profile } = await makePractitioner();
      await owner.credential.create({
        data: {
          practitionerId: profile.id,
          type: "QUALIFICATION",
          title: "Test qualification",
          issuer: "Test issuer",
          showToCustomers: true,
          verifiedAt: new Date(),
          verifiedByUserId: (await makeUser("ADMIN")).user.id,
        },
      });
      const grant = grantFor(res.bookingId);
      expect((await getTrackingWithGrant(grant))!.practitioner).toBeNull();

      await owner.booking.update({
        where: { id: res.bookingId },
        data: {
          status: "PRACTITIONER_ASSIGNED",
          assignedPractitionerId: profile.id,
          quotedFeePaise: 80000,
        },
      });
      const assigned = (await getTrackingWithGrant(grant))!;
      expect(assigned.practitioner?.credentials.map((c) => c.title)).toEqual([
        "Test qualification",
      ]);
      expect(assigned.visit).toBeNull();
    });
  });

  describe("change requests", () => {
    it("records a request without changing the booking, with the charge for the status", async () => {
      const res = await createBookingRequest(GUEST, bookingInput());
      const grant = grantFor(res.bookingId);

      const early = await requestBookingChange(GUEST, { grant }, { type: "CANCEL" });
      expect(early.chargePaise).toBe(0);
      await expect(requestBookingChange(GUEST, { grant }, { type: "CANCEL" })).rejects.toThrow(
        ChangeNotAllowedError,
      );

      await owner.booking.update({ where: { id: res.bookingId }, data: { status: "CONFIRMED" } });
      const late = await requestBookingChange(
        GUEST,
        { grant },
        { type: "RESCHEDULE", newDate: dateInDays(5), newTimeSlot: "EVENING" },
      );
      expect(late.chargePaise).toBe(5000);

      const b = await owner.booking.findUniqueOrThrow({ where: { id: res.bookingId } });
      expect(b.status).toBe("CONFIRMED");
      const crs = await owner.changeRequest.findMany({
        where: { bookingId: res.bookingId },
        orderBy: { createdAt: "asc" },
      });
      expect(crs.map((c) => [c.type, c.statusAtRequest, c.status, c.initiatedBy])).toEqual([
        ["CANCEL", "REQUEST_RECEIVED", "OPEN", "CUSTOMER"],
        ["RESCHEDULE", "CONFIRMED", "OPEN", "CUSTOMER"],
      ]);
      expect(await owner.customerCharge.count()).toBe(0);
      const view = (await getTrackingWithGrant(grant))!;
      expect(view.openChangeRequests.map((c) => c.type)).toEqual(["CANCEL", "RESCHEDULE"]);
    });

    it("refuses finished bookings, bad input and missing access", async () => {
      const res = await createBookingRequest(GUEST, bookingInput());
      const grant = grantFor(res.bookingId);
      await expect(
        requestBookingChange(GUEST, { grant }, { type: "CANCEL", status: "CANCELLED" }),
      ).rejects.toThrow(ValidationError);
      await expect(
        requestBookingChange(GUEST, { grant: "forged" }, { type: "CANCEL" }),
      ).rejects.toThrow(NotFoundError);
      await owner.booking.update({ where: { id: res.bookingId }, data: { status: "COMPLETED" } });
      await expect(requestBookingChange(GUEST, { grant }, { type: "CANCEL" })).rejects.toThrow(
        ChangeNotAllowedError,
      );
    });

    it("lets a customer change only their own booking", async () => {
      const alice = await verifiedCustomer();
      const bob = await verifiedCustomer();
      const res = await createBookingRequest(alice.actor, bookingInput());
      await expect(
        requestBookingChange(bob.actor, { bookingId: res.bookingId }, { type: "CANCEL" }),
      ).rejects.toThrow(NotFoundError);
      await expect(
        requestBookingChange(GUEST, { bookingId: res.bookingId }, { type: "CANCEL" }),
      ).rejects.toThrow();
      await expect(
        requestBookingChange(alice.actor, { bookingId: res.bookingId }, { type: "CANCEL" }),
      ).resolves.toEqual({ chargePaise: 0 });
    });
  });

  describe("customer accounts", () => {
    it("lists only the customer's own requests, after email verification", async () => {
      const unverified = await makeUser("CUSTOMER");
      await createBookingRequest(unverified.actor, bookingInput({ contactMobile: "9000000003" }));
      expect(await listTrackingForCustomer(unverified.actor)).toEqual({ emailVerified: false });

      const alice = await verifiedCustomer();
      const bob = await verifiedCustomer();
      const mine = await createBookingRequest(alice.actor, bookingInput());
      await createBookingRequest(GUEST, bookingInput({ contactMobile: "9123456780" }));
      const list = await listTrackingForCustomer(alice.actor);
      expect(list.emailVerified && list.bookings.map((b) => b.id)).toEqual([mine.bookingId]);
      expect(JSON.stringify(list)).not.toContain("House 12");
      expect(await getTrackingForCustomer(bob.actor, mine.bookingId)).toBeNull();
      expect(await getTrackingForCustomer(alice.actor, mine.bookingId)).not.toBeNull();
      expect((await listTrackingForCustomer(bob.actor)) as unknown).toEqual({
        emailVerified: true,
        bookings: [],
      });
    });
  });
});
