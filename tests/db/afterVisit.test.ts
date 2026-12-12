/**
 * Part 9: receipts, feedback, follow-up requests, privacy requests, data
 * export, anonymising and the retention job. Calls the services and
 * repositories the pages and actions call, as a forged request would.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { clearRateLimitHits } from "@/server/repositories/rateLimitStore";
import { env } from "@/lib/env";
import { createTrackingGrant } from "@/lib/security/trackingGrant";
import { GUEST, type Actor } from "@/server/authz/actor";
import { ForbiddenError, NotFoundError, ValidationError, WorkflowError } from "@/server/errors";
import { getTrackingForCustomer, getTrackingForGrantHolder } from "@/server/repositories/bookings";
import { listFeedbackForAdmin } from "@/server/repositories/customerVisits";
import { FreshTotpError } from "@/server/repositories/mfa";
import {
  anonymiseForDataRequest,
  applyContactWithdrawal,
  runRetentionJob,
} from "@/server/repositories/privacy";
import { NO_CONTEXT } from "@/server/requestContext";
import { createBookingRequest, lookUpBookingForTracking } from "@/server/services/bookingService";
import {
  exportMyData,
  getFollowUpPrefill,
  getFollowUpPrefillFor,
  getReceipt,
  leaveFeedback,
  sendAccountDataRequest,
  sendGuestDataRequest,
} from "@/server/services/customerVisitService";

import { makeAccount, signInWithMfa, totpAt } from "./authHelpers";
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

const ctx = NO_CONTEXT;
const DAY = 86_400_000;
const CIPHERTEXT = /v1\.[A-Za-z0-9_-]{1,32}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;
const grantFor = (bookingId: string) => createTrackingGrant(env.SESSION_SECRET, bookingId).value;

async function verifiedCustomer() {
  const c = await makeUser("CUSTOMER");
  await owner.user.update({ where: { id: c.user.id }, data: { emailVerifiedAt: new Date() } });
  return c;
}

async function setup() {
  await makeCoverage("110001");
  const service = await makeService("physiotherapy-home-visit");
  const concern = await owner.concern.create({
    data: { slug: "knee-pain", label: "Knee pain", isActive: true },
  });
  const { user: adminUser } = await makeUser("ADMIN");
  const p = await makePractitioner();
  await owner.credential.create({
    data: {
      practitionerId: p.profile.id,
      type: "REGISTRATION",
      title: "Registered physiotherapist",
      issuer: "Test council",
      number: "REG-TEST-1",
      showToCustomers: true,
      verifiedAt: new Date(),
      verifiedByUserId: adminUser.id,
    },
  });
  await owner.credential.create({
    data: {
      practitionerId: p.profile.id,
      type: "IDENTITY",
      title: "Identity document",
      issuer: "Test issuer",
      number: "ID-SECRET-9",
      showToCustomers: false,
      verifiedAt: new Date(),
      verifiedByUserId: adminUser.id,
    },
  });
  const customer = await verifiedCustomer();
  const other = await verifiedCustomer();
  const own = await createBookingRequest(
    customer.actor,
    bookingInput({ serviceId: service.id, contactMobile: "98765 43210" }),
  );
  return { service, concern, p, customer, other, bookingId: own.bookingId };
}

/** Moves a booking to Completed (as Part 8 would), optionally with a payment. */
async function complete(
  bookingId: string,
  practitionerId: string,
  opts: { outcome?: "SERVICE_PROVIDED" | "CUSTOMER_UNAVAILABLE"; paid?: boolean; at?: Date } = {},
) {
  const at = opts.at ?? new Date();
  await owner.booking.update({
    where: { id: bookingId },
    data: {
      status: "COMPLETED",
      assignedPractitionerId: practitionerId,
      completedAt: at,
      visitOutcome: opts.outcome ?? "SERVICE_PROVIDED",
      quotedFeePaise: 120000,
    },
  });
  const p = await owner.practitionerProfile.findUniqueOrThrow({ where: { id: practitionerId } });
  if (opts.paid ?? true) {
    await owner.visitPayment.create({
      data: {
        bookingId,
        amountPaise: 120000,
        method: "UPI",
        collectedAt: at,
        recordedByUserId: p.userId,
      },
    });
  }
}

describe.runIf(dbAvailable)("after the visit and privacy rights (Part 9)", () => {
  beforeEach(resetDb);

  describe("receipts", () => {
    it("the owner and the guest with the grant get the receipt; nobody else does", async () => {
      const s = await setup();
      await complete(s.bookingId, s.p.profile.id);

      const r = await getReceipt(s.customer.actor, { bookingId: s.bookingId });
      expect(r).not.toBeNull();
      expect(r!.amountPaise).toBe(120000);
      expect(r!.paymentMethod).toBe("UPI");
      expect(r!.serviceName).toBe("physiotherapy home visit");
      expect(r!.practitioner.credentials).toEqual([
        {
          type: "REGISTRATION",
          title: "Registered physiotherapist",
          issuer: "Test council",
          number: "REG-TEST-1",
        },
      ]);
      expect(JSON.stringify(r)).not.toContain("ID-SECRET-9");
      expect(await getReceipt(GUEST, { grant: grantFor(s.bookingId) })).not.toBeNull();

      // Another customer, by id: not found.
      expect(await getReceipt(s.other.actor, { bookingId: s.bookingId })).toBeNull();
      // A guest with no grant, or a grant for another booking: not found.
      expect(await getReceipt(GUEST, { grant: null })).toBeNull();
      expect(await getReceipt(GUEST, { bookingId: s.bookingId })).toBeNull();
      const otherBooking = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "91234 56789" }),
      );
      expect(await getReceipt(GUEST, { grant: grantFor(otherBooking.bookingId) })).toBeNull();
      // Staff never get a customer receipt this way.
      const { actor: rep } = await makeUser("REPRESENTATIVE");
      expect(await getReceipt(rep, { bookingId: s.bookingId })).toBeNull();
    });

    it("the reference with the wrong mobile number never leads to a receipt", async () => {
      const s = await setup();
      await complete(s.bookingId, s.p.profile.id);
      const b = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(await lookUpBookingForTracking(b.referenceCode, "91234 56789")).toBeNull();
      expect(await lookUpBookingForTracking(b.referenceCode, "98765 43210")).toBe(s.bookingId);
    });

    it("only for a provided service with a recorded payment", async () => {
      const s = await setup();
      expect(await getReceipt(s.customer.actor, { bookingId: s.bookingId })).toBeNull();
      await complete(s.bookingId, s.p.profile.id, { paid: false });
      expect(await getReceipt(s.customer.actor, { bookingId: s.bookingId })).toBeNull();
      const t = await getTrackingForCustomer(s.customer.actor, s.bookingId);
      expect(t!.afterVisit).toEqual({
        receiptAvailable: false,
        feedbackGiven: false,
        canFollowUp: true,
      });

      const second = await createBookingRequest(
        s.customer.actor,
        bookingInput({ serviceId: s.service.id, contactMobile: "98765 43210" }),
      );
      await complete(second.bookingId, s.p.profile.id, { outcome: "CUSTOMER_UNAVAILABLE" });
      expect(await getReceipt(s.customer.actor, { bookingId: second.bookingId })).toBeNull();
    });
  });

  describe("feedback", () => {
    it("only after Completed, only once, encrypted at rest, ADMIN-only to read", async () => {
      const s = await setup();
      const input = { rating: "5", comment: "Kind and on time." };
      await expect(
        leaveFeedback(s.customer.actor, { bookingId: s.bookingId }, input),
      ).rejects.toThrow(WorkflowError);

      await complete(s.bookingId, s.p.profile.id);
      await expect(leaveFeedback(s.other.actor, { bookingId: s.bookingId }, input)).rejects.toThrow(
        NotFoundError,
      );
      await expect(
        leaveFeedback(s.customer.actor, { bookingId: s.bookingId }, { rating: "6" }),
      ).rejects.toThrow(ValidationError);
      await expect(
        leaveFeedback(s.customer.actor, { bookingId: s.bookingId }, { rating: "5", extra: "x" }),
      ).rejects.toThrow(ValidationError);

      await leaveFeedback(s.customer.actor, { bookingId: s.bookingId }, input);
      await clearRateLimitHits(); // Part 11: 5 an hour per IP; this test is about the one-feedback rule.
      await expect(
        leaveFeedback(s.customer.actor, { bookingId: s.bookingId }, input),
      ).rejects.toThrow(/already have your feedback/);
      // The guest path cannot add a second one either.
      await expect(
        leaveFeedback(GUEST, { grant: grantFor(s.bookingId) }, { rating: "1" }),
      ).rejects.toThrow(/already have your feedback/);
      expect(await owner.feedback.count()).toBe(1);

      const [row] = await ownerQuery<{ commentEnc: string }>(`SELECT "commentEnc" FROM "Feedback"`);
      expect(row!.commentEnc).toMatch(CIPHERTEXT);
      expect(row!.commentEnc).not.toContain("Kind");

      const { actor: rep } = await makeUser("REPRESENTATIVE");
      await expect(listFeedbackForAdmin(rep, ctx)).rejects.toThrow(ForbiddenError);
      const { actor: admin } = await makeUser("ADMIN");
      const list = await listFeedbackForAdmin(admin, ctx);
      expect(list).toHaveLength(1);
      expect(list[0]!.comment).toBe("Kind and on time.");
      expect(list[0]!.rating).toBe(5);
      const t = await getTrackingForCustomer(s.customer.actor, s.bookingId);
      expect(t!.afterVisit!.feedbackGiven).toBe(true);
    });

    it("a guest with the tracking grant can leave feedback", async () => {
      const s = await setup();
      const guest = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "91234 56789" }),
      );
      await complete(guest.bookingId, s.p.profile.id);
      await leaveFeedback(GUEST, { grant: grantFor(guest.bookingId) }, { rating: "4" });
      expect(await owner.feedback.count({ where: { bookingId: guest.bookingId } })).toBe(1);
    });
  });

  describe("follow-up requests", () => {
    it("the owner gets the address; another customer gets nothing; a guest gets no address", async () => {
      const s = await setup();
      expect(await getFollowUpPrefill(s.customer.actor, { bookingId: s.bookingId })).toBeNull();
      await complete(s.bookingId, s.p.profile.id);

      const mine = await getFollowUpPrefill(s.customer.actor, { bookingId: s.bookingId });
      expect(mine).toMatchObject({
        followUpOfBookingId: s.bookingId,
        need: `service:${s.service.id}`,
        locality: "Test locality",
        pinCode: "110001",
        addressLine: "House 12, Test Street",
        landmark: "Near the test park",
        accessInstructions: "Second floor, ring twice",
      });
      expect(await getFollowUpPrefill(s.other.actor, { bookingId: s.bookingId })).toBeNull();
      expect(await getFollowUpPrefillFor(s.other.actor, s.bookingId, null)).toBeNull();
      expect(await getFollowUpPrefill(GUEST, { bookingId: s.bookingId })).toBeNull();

      const viaGrant = await getFollowUpPrefillFor(GUEST, s.bookingId, grantFor(s.bookingId));
      expect(viaGrant).toMatchObject({ pinCode: "110001", addressLine: null, landmark: null });
      // A grant for a different booking does not open this one.
      const otherBooking = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "91234 56789" }),
      );
      expect(
        await getFollowUpPrefillFor(GUEST, s.bookingId, grantFor(otherBooking.bookingId)),
      ).toBeNull();
    });

    it("a new booking is linked only when the follow-up is verified", async () => {
      const s = await setup();
      await owner.booking.update({ where: { id: s.bookingId }, data: { concernId: s.concern.id } });
      await complete(s.bookingId, s.p.profile.id);

      const linked = await createBookingRequest(
        s.customer.actor,
        bookingInput({ serviceId: s.service.id, contactMobile: "98765 43210" }),
        { followUpOf: s.bookingId },
      );
      const row = await owner.booking.findUniqueOrThrow({ where: { id: linked.bookingId } });
      expect(row.followUpOfBookingId).toBe(s.bookingId);
      expect(row.concernId).toBe(s.concern.id);
      expect(row.status).toBe("REQUEST_RECEIVED");

      const forged = await createBookingRequest(
        s.other.actor,
        bookingInput({ serviceId: s.service.id, contactMobile: "91234 56789" }),
        { followUpOf: s.bookingId },
      );
      const forgedRow = await owner.booking.findUniqueOrThrow({ where: { id: forged.bookingId } });
      expect(forgedRow.followUpOfBookingId).toBeNull();

      const guest = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "93333 33333" }),
        { followUpOf: s.bookingId, grant: grantFor(s.bookingId) },
      );
      const guestRow = await owner.booking.findUniqueOrThrow({ where: { id: guest.bookingId } });
      expect(guestRow.followUpOfBookingId).toBe(s.bookingId);
    });
  });

  describe("privacy requests and export", () => {
    it("account requests reach the admin inbox, once per type", async () => {
      const s = await setup();
      await sendAccountDataRequest(s.customer.actor, { type: "DELETE", details: "" });
      await expect(sendAccountDataRequest(s.customer.actor, { type: "DELETE" })).rejects.toThrow(
        /already have this request/,
      );
      await expect(
        sendAccountDataRequest(s.customer.actor, { type: "CORRECTION", details: "" }),
      ).rejects.toThrow(ValidationError);
      await expect(
        sendAccountDataRequest(s.customer.actor, { type: "EXPORT", userId: s.other.user.id }),
      ).rejects.toThrow(ValidationError);
      const { actor: rep } = await makeUser("REPRESENTATIVE");
      await expect(sendAccountDataRequest(rep, { type: "EXPORT" })).rejects.toThrow(ForbiddenError);

      const rows = await owner.dataRequest.findMany({});
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ type: "DELETE", userId: s.customer.user.id, status: "OPEN" });
      expect(await owner.staffTask.count({ where: { type: "DATA_REQUEST" } })).toBe(1);
    });

    it("guests need the reference AND the mobile number", async () => {
      const s = await setup();
      const guest = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "91234 56789" }),
      );
      const ref = (await owner.booking.findUniqueOrThrow({ where: { id: guest.bookingId } }))
        .referenceCode;
      await expect(
        sendGuestDataRequest(GUEST, {
          reference: ref,
          mobile: "98765 43210",
          type: "WITHDRAW_CONTACT",
        }),
      ).rejects.toThrow(ValidationError);
      expect(await owner.dataRequest.count()).toBe(0);
      await sendGuestDataRequest(GUEST, {
        reference: ref,
        mobile: "91234 56789",
        type: "WITHDRAW_CONTACT",
        details: "Please stop calling me.",
      });
      const dr = await owner.dataRequest.findFirstOrThrow({});
      expect(dr.bookingId).toBe(guest.bookingId);
      expect(dr.detailsEnc).toMatch(CIPHERTEXT);

      const { user: adminUser, actor: admin } = await makeUser("ADMIN");
      void adminUser;
      await applyContactWithdrawal(admin, { dataRequestId: dr.id }, ctx);
      const contact = await owner.consentRecord.findFirstOrThrow({
        where: { bookingId: guest.bookingId, type: "CONTACT" },
      });
      expect(contact.withdrawnAt).not.toBeNull();
      expect((await owner.dataRequest.findUniqueOrThrow({ where: { id: dr.id } })).status).toBe(
        "COMPLETED",
      );
      void s;
    });

    it("the export contains only the requester's own data", async () => {
      const s = await setup();
      // Same mobile number, but a guest booking and another customer's booking.
      await createBookingRequest(GUEST, bookingInput({ contactMobile: "98765 43210" }));
      await createBookingRequest(
        s.other.actor,
        bookingInput({ contactMobile: "91234 56789", addressLine: "Other person's house" }),
      );
      const data = await exportMyData(s.customer.actor, ctx);
      const own = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(data.account.email).toBe(s.customer.user.email);
      expect(data.bookings).toHaveLength(1);
      expect(data.bookings[0]!.reference).toContain(own.referenceCode.slice(0, 5));
      expect(data.bookings[0]!.address).toBe("House 12, Test Street");
      expect(JSON.stringify(data)).not.toContain("Other person's house");
      expect(JSON.stringify(data)).not.toMatch(CIPHERTEXT);
      await expect(exportMyData(GUEST, ctx)).rejects.toThrow(ForbiddenError);
      const { actor: admin } = await makeUser("ADMIN");
      await expect(exportMyData(admin, ctx)).rejects.toThrow(ForbiddenError);
    });
  });

  describe("anonymising a deletion request", () => {
    it("needs a fresh 2FA code and finished bookings, then removes personal fields", async () => {
      const s = await setup();
      await owner.bookingEvent.create({
        data: {
          bookingId: s.bookingId,
          type: "COMMUNICATION_LOGGED",
          actorRole: "REPRESENTATIVE",
          noteEnc: "v1.test.aaaa.bbbb.cccc",
        },
      });
      await sendAccountDataRequest(s.customer.actor, { type: "DELETE" });
      const dr = await owner.dataRequest.findFirstOrThrow({});
      const now = new Date();
      const adminAccount = await makeAccount("ADMIN");
      const signedIn = await signInWithMfa(adminAccount.email, now);
      await expect(
        anonymiseForDataRequest(
          signedIn.actor,
          { dataRequestId: dr.id, totpCode: "000000" },
          ctx,
          now,
        ),
      ).rejects.toThrow(FreshTotpError);

      const t1 = new Date(now.getTime() + 60_000);
      await expect(
        anonymiseForDataRequest(
          signedIn.actor,
          { dataRequestId: dr.id, totpCode: await totpAt(signedIn.secret, t1) },
          ctx,
          t1,
        ),
      ).rejects.toThrow(/still open/);

      await complete(s.bookingId, s.p.profile.id);
      await leaveFeedback(
        s.customer.actor,
        { bookingId: s.bookingId },
        {
          rating: "4",
          comment: "My knee is better",
        },
      );
      // Part 14 (F-04): contact messages from the requester's mobile or email are deleted too.
      const own = await owner.contactMessage.create({
        data: { name: "Asha", mobileE164: "+919876543210", messageEnc: "v1.k1.aaaa.bbbb.cccc" },
      });
      const ownEmail = await owner.contactMessage.create({
        data: {
          name: "Asha",
          email: s.customer.user.email.toUpperCase(),
          messageEnc: "v1.k1.aaaa.bbbb.cccc",
        },
      });
      const other = await owner.contactMessage.create({
        data: { name: "Someone", mobileE164: "+919811111111", messageEnc: "v1.k1.dddd.eeee.ffff" },
      });
      const t2 = new Date(now.getTime() + 120_000);
      await anonymiseForDataRequest(
        signedIn.actor,
        { dataRequestId: dr.id, totpCode: await totpAt(signedIn.secret, t2) },
        ctx,
        t2,
      );
      const b = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(b).toMatchObject({
        contactName: "Removed",
        contactMobileE164: null,
        addressLineEnc: null,
        concernTextEnc: null,
        existingConditionEnc: null,
        accessInstructionsEnc: null,
        landmarkEnc: null,
        status: "COMPLETED",
        quotedFeePaise: 120000,
      });
      expect(b.anonymisedAt).not.toBeNull();
      // Kept: payment and history; event notes cleared through the owner function.
      expect(await owner.visitPayment.count({ where: { bookingId: s.bookingId } })).toBe(1);
      const events = await owner.bookingEvent.findMany({ where: { bookingId: s.bookingId } });
      expect(events.length).toBeGreaterThan(1);
      expect(events.every((e) => e.noteEnc === null)).toBe(true);
      expect((await owner.feedback.findFirstOrThrow({})).commentEnc).toBeNull();
      const u = await owner.user.findUniqueOrThrow({ where: { id: s.customer.user.id } });
      expect(u.email).toBe(`deleted-${u.id}@deleted.invalid`);
      expect(u.status).toBe("SUSPENDED");
      expect((await owner.dataRequest.findUniqueOrThrow({ where: { id: dr.id } })).status).toBe(
        "COMPLETED",
      );
      expect(
        await owner.contactMessage.count({ where: { id: { in: [own.id, ownEmail.id] } } }),
      ).toBe(0);
      expect(
        await owner.contactMessage.findUniqueOrThrow({ where: { id: other.id } }),
      ).toMatchObject({
        name: "Someone",
        mobileE164: "+919811111111",
        messageEnc: "v1.k1.dddd.eeee.ffff",
      });
      // The reference with the old mobile number finds nothing any more.
      expect(await lookUpBookingForTracking(b.referenceCode, "98765 43210")).toBeNull();
    });

    it("the app role still cannot change booking history directly", async () => {
      const s = await setup();
      const { db } = await import("@/server/db");
      await expect(
        db.bookingEvent.updateMany({
          where: { bookingId: s.bookingId },
          data: { type: "CHARGE_WAIVED" },
        }),
      ).rejects.toThrow();
      // The owner function clears only the note; any other change is still refused.
      await expect(
        ownerQuery(`UPDATE "BookingEvent" SET "type" = 'CHARGE_WAIVED' WHERE "bookingId" = $1`, [
          s.bookingId,
        ]),
      ).rejects.toThrow(/append-only/);
    });
  });

  describe("retention job", () => {
    it("does nothing while the setting is unset", async () => {
      const s = await setup();
      await complete(s.bookingId, s.p.profile.id, { at: new Date(Date.now() - 400 * DAY) });
      const before = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(await runRetentionJob()).toEqual({ enabled: false, erased: 0 });
      const after = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(after.addressLineEnc).toBe(before.addressLineEnc);
      expect(after.sensitiveErasedAt).toBeNull();
    });

    it("when set, erases only old completed or cancelled bookings' sensitive fields", async () => {
      const s = await setup();
      await owner.setting.create({ data: { key: "retentionDaysSensitive", value: 365 } });
      await complete(s.bookingId, s.p.profile.id, { at: new Date(Date.now() - 400 * DAY) });
      const recent = await createBookingRequest(
        s.customer.actor,
        bookingInput({ serviceId: s.service.id, contactMobile: "98765 43210" }),
      );
      await complete(recent.bookingId, s.p.profile.id, { at: new Date(Date.now() - 10 * DAY) });
      const open = await createBookingRequest(
        GUEST,
        bookingInput({ contactMobile: "91234 56789" }),
      );

      expect(await runRetentionJob()).toEqual({ enabled: true, erased: 1 });
      const old = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(old.addressLineEnc).toBeNull();
      expect(old.concernTextEnc).toBeNull();
      expect(old.contactName).toBe("Asha Test"); // names stay; only a deletion request removes them
      expect(old.sensitiveErasedAt).not.toBeNull();
      for (const id of [recent.bookingId, open.bookingId]) {
        const b = await owner.booking.findUniqueOrThrow({ where: { id } });
        expect(b.addressLineEnc).toMatch(CIPHERTEXT);
      }
      // A second run finds nothing new.
      expect(await runRetentionJob()).toEqual({ enabled: true, erased: 0 });
    });
  });

  describe("charges on tracking", () => {
    it("pending charges show with the reason they were added", async () => {
      const s = await setup();
      const requestedAt = new Date(Date.now() - DAY);
      const cr = await owner.changeRequest.create({
        data: {
          bookingId: s.bookingId,
          type: "CANCEL",
          initiatedBy: "CUSTOMER",
          statusAtRequest: "CONFIRMED",
          status: "APPLIED",
          createdAt: requestedAt,
        },
      });
      await owner.customerCharge.create({
        data: {
          bookingId: s.bookingId,
          changeRequestId: cr.id,
          type: "CANCELLATION",
          amountPaise: 10000,
        },
      });
      const viaAccount = await getTrackingForCustomer(s.customer.actor, s.bookingId);
      const viaGrant = await getTrackingForGrantHolder(s.bookingId);
      for (const t of [viaAccount!, viaGrant!]) {
        expect(t.pendingCharges).toHaveLength(1);
        expect(t.pendingCharges[0]).toMatchObject({
          type: "CANCELLATION",
          amountPaise: 10000,
          statusAtRequest: "CONFIRMED",
          requestedAt,
        });
      }
    });
  });

  it("guests and other customers cannot act on bookings as owners", async () => {
    const s = await setup();
    const actors: Actor[] = [GUEST, s.other.actor];
    for (const actor of actors) {
      expect(await getReceipt(actor, { bookingId: s.bookingId })).toBeNull();
      expect(await getFollowUpPrefill(actor, { bookingId: s.bookingId })).toBeNull();
    }
  });
});
