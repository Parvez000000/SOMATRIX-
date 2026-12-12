/**
 * Part 7: operations and admin panel. Role boundaries (calling the
 * repositories the server actions call, as a forged request would), the
 * status workflow and its guards, assignment eligibility, change requests and
 * charges, and the audit trail for address and mobile views.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { GUEST, type Actor } from "@/server/authz/actor";
import { ForbiddenError, NotFoundError, ValidationError, WorkflowError } from "@/server/errors";
import {
  listConcernsForAdmin,
  listCompletedVisits,
  exportCompletedVisitsCsv,
  listContactMessages,
  listDataRequests,
  saveConcern,
} from "@/server/repositories/adminData";
import {
  getBookingDetailForStaff,
  listRequestQueue,
  performWorkflowAction,
  revealBookingContact,
} from "@/server/repositories/bookingOps";
import { insertCustomerChangeRequest } from "@/server/repositories/bookings";
import {
  handleChangeRequest,
  listChangeRequestInbox,
  listPendingCharges,
  waiveCharge,
} from "@/server/repositories/changeRequests";
import { getEligiblePractitioners } from "@/server/repositories/eligibility";
import { FreshTotpError } from "@/server/repositories/mfa";
import { getMessageDrafts, logMessageSent } from "@/server/repositories/opsMessages";
import { changePractitionerStatus } from "@/server/repositories/practitioners";
import { createService } from "@/server/repositories/services";
import { getSettingsForAdmin, updateSettings } from "@/server/repositories/settings";
import {
  changeUserRole,
  inviteStaff,
  listAuditLog,
  setUserActive,
} from "@/server/repositories/staff";
import { createStaffTask, listOpenStaffTasks } from "@/server/repositories/staffTasks";
import { createBookingRequest } from "@/server/services/bookingService";
import { DEFAULT_SETTINGS } from "@/server/settings/definitions";
import { NO_CONTEXT } from "@/server/requestContext";

import { makeAccount, signInWithMfa, totpAt } from "./authHelpers";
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

const ctx = NO_CONTEXT;
const HOUR = 3_600_000;

async function setup() {
  await makeCoverage("110001");
  const service = await makeService("physiotherapy-home-visit");
  await owner.service.update({
    where: { id: service.id },
    data: { feeGuidanceMinPaise: 80_000, feeGuidanceMaxPaise: 150_000 },
  });
  const { actor: rep } = await makeUser("REPRESENTATIVE");
  const { actor: admin } = await makeUser("ADMIN");
  const p = await makePractitioner();
  await owner.serviceApproval.create({
    data: {
      practitionerId: p.profile.id,
      serviceId: service.id,
      approvedByUserId: admin.kind === "user" ? admin.userId : "",
    },
  });
  // Available every day 06:00-22:00 so the window check passes without an override.
  for (let weekday = 0; weekday < 7; weekday++) {
    await owner.availabilityRule.create({
      data: {
        practitionerId: p.profile.id,
        weekday,
        startMinute: 6 * 60,
        endMinute: 22 * 60,
        updatedByUserId: p.user.id,
      },
    });
  }
  const booking = await createBookingRequest(
    GUEST,
    bookingInput({ serviceId: service.id, preferredDate: dateInDays(3) }),
  );
  return { service, rep, admin, practitioner: p, bookingId: booking.bookingId };
}

const windowFor = (practitionerId: string, days = 3) => ({
  practitionerId,
  windowDate: dateInDays(days),
  windowStart: "10:00",
  windowEnd: "11:00",
});

/** Takes a booking from Request received to Confirmed. */
async function confirmBooking(actor: Actor, bookingId: string, practitionerId: string) {
  await performWorkflowAction(actor, bookingId, { action: "CLAIM" }, ctx);
  await performWorkflowAction(actor, bookingId, { action: "SET_FEE", feeRupees: "1200" }, ctx);
  await performWorkflowAction(actor, bookingId, { action: "MARK_AVAILABILITY_CHECKED" }, ctx);
  await performWorkflowAction(
    actor,
    bookingId,
    { action: "ASSIGN", ...windowFor(practitionerId) },
    ctx,
  );
  await performWorkflowAction(
    actor,
    bookingId,
    { action: "RECORD_ACCEPTANCE", confirmed: "yes" },
    ctx,
  );
  await performWorkflowAction(actor, bookingId, { action: "CONFIRM" }, ctx);
}

const statusOf = async (id: string) =>
  (await owner.booking.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;

describe.runIf(dbAvailable)("operations panel (Part 7)", () => {
  beforeEach(resetDb);

  describe("happy path", () => {
    it("a request goes from Request received to Confirmed, with an event per step", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      const b = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(b.status).toBe("CONFIRMED");
      expect(b.quotedFeePaise).toBe(120_000);
      expect(b.assignedPractitionerId).toBe(s.practitioner.profile.id);
      expect(b.customerAcceptedPractitionerId).toBe(s.practitioner.profile.id);
      expect(b.confirmedAt).not.toBeNull();
      const events = await owner.bookingEvent.findMany({
        where: { bookingId: s.bookingId },
        orderBy: { createdAt: "asc" },
      });
      expect(events.filter((e) => e.type === "STATUS_CHANGED").map((e) => e.toStatus)).toEqual([
        "AWAITING_CUSTOMER_CALL",
        "AVAILABILITY_CHECKED",
        "PRACTITIONER_ASSIGNED",
        "CONFIRMED",
      ]);
      expect(events.map((e) => e.type)).toEqual(
        expect.arrayContaining([
          "FEE_QUOTED",
          "PRACTITIONER_ASSIGNED",
          "WINDOW_SET",
          "CUSTOMER_ACCEPTED",
        ]),
      );
    });

    it("stores step notes and communication notes encrypted", async () => {
      const s = await setup();
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "CLAIM", note: "Spoke to daughter first" },
        ctx,
      );
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "LOG_COMMUNICATION", channel: "CALL", note: "Customer prefers mornings" },
        ctx,
      );
      const ev = await owner.bookingEvent.findFirstOrThrow({
        where: { bookingId: s.bookingId, type: "STATUS_CHANGED" },
      });
      expect(ev.noteEnc).not.toContain("daughter");
      const log = await owner.communicationLog.findFirstOrThrow({
        where: { bookingId: s.bookingId },
      });
      expect(log.noteEnc).not.toContain("mornings");
      const detail = await getBookingDetailForStaff(s.rep, s.bookingId, ctx);
      expect(detail?.events.some((e) => e.note === "Spoke to daughter first")).toBe(true);
      expect(detail?.communications[0]?.note).toBe("Customer prefers mornings");
    });
  });

  describe("transitions and guards", () => {
    it("rejects illegal transitions", async () => {
      const s = await setup();
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "CONFIRM" }, ctx),
      ).rejects.toThrow(WorkflowError);
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "MARK_AVAILABILITY_CHECKED" }, ctx),
      ).rejects.toThrow(WorkflowError);
      await expect(
        performWorkflowAction(
          s.rep,
          s.bookingId,
          { action: "ASSIGN", ...windowFor(s.practitioner.profile.id) },
          ctx,
        ),
      ).rejects.toThrow(WorkflowError);
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "MARK_RESCHEDULED" }, ctx),
      ).rejects.toThrow(WorkflowError);
      expect(await statusOf(s.bookingId)).toBe("REQUEST_RECEIVED");
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "CANCEL", reason: "SPAM_OR_INVALID" },
        ctx,
      );
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "CLAIM" }, ctx),
      ).rejects.toThrow(WorkflowError);
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "CANCEL", reason: "OTHER" }, ctx),
      ).rejects.toThrow(WorkflowError);
    });

    it("ignores a client-sent status or extra fields", async () => {
      const s = await setup();
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "CLAIM", status: "CONFIRMED" }, ctx),
      ).rejects.toThrow(ValidationError);
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "MAKE_CONFIRMED" }, ctx),
      ).rejects.toThrow(ValidationError);
    });

    it("the CONFIRMED guard needs acceptance, and re-assignment needs acceptance again", async () => {
      const s = await setup();
      const pid = s.practitioner.profile.id;
      await performWorkflowAction(s.rep, s.bookingId, { action: "CLAIM" }, ctx);
      await performWorkflowAction(s.rep, s.bookingId, { action: "MARK_AVAILABILITY_CHECKED" }, ctx);
      await performWorkflowAction(s.rep, s.bookingId, { action: "ASSIGN", ...windowFor(pid) }, ctx);
      // No fee, no acceptance.
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "CONFIRM" }, ctx),
      ).rejects.toThrow(WorkflowError);
      await expect(
        performWorkflowAction(
          s.rep,
          s.bookingId,
          { action: "RECORD_ACCEPTANCE", confirmed: "yes" },
          ctx,
        ),
      ).rejects.toThrow(WorkflowError);
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "SET_FEE", feeRupees: "1000" },
        ctx,
      );
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "RECORD_ACCEPTANCE", confirmed: "yes" },
        ctx,
      );
      // Changing the fee clears acceptance.
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "SET_FEE", feeRupees: "1100" },
        ctx,
      );
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "CONFIRM" }, ctx),
      ).rejects.toThrow(WorkflowError);
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "RECORD_ACCEPTANCE", confirmed: "yes" },
        ctx,
      );
      await performWorkflowAction(s.rep, s.bookingId, { action: "CONFIRM" }, ctx);
      expect(await statusOf(s.bookingId)).toBe("CONFIRMED");

      // Re-assigning returns to PRACTITIONER_ASSIGNED and clears acceptance.
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "REASSIGN", ...windowFor(pid, 4) },
        ctx,
      );
      const b = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(b.status).toBe("PRACTITIONER_ASSIGNED");
      expect(b.customerAcceptedAt).toBeNull();
      expect(b.confirmedAt).toBeNull();
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "CONFIRM" }, ctx),
      ).rejects.toThrow(WorkflowError);
    });

    it("assignment needs the customer's sharing consent, recorded on the call", async () => {
      await makeCoverage("110001");
      const service = await makeService("physio");
      const { actor: rep } = await makeUser("REPRESENTATIVE");
      const p = await makePractitioner();
      await owner.serviceApproval.create({
        data: { practitionerId: p.profile.id, serviceId: service.id, approvedByUserId: p.user.id },
      });
      const { bookingId } = await createBookingRequest(
        GUEST,
        bookingInput({ serviceId: service.id, practitionerShareConsent: false }),
      );
      await performWorkflowAction(rep, bookingId, { action: "CLAIM" }, ctx);
      await performWorkflowAction(rep, bookingId, { action: "MARK_AVAILABILITY_CHECKED" }, ctx);
      const w = { ...windowFor(p.profile.id), availabilityOverride: "yes" as const };
      await expect(
        performWorkflowAction(rep, bookingId, { action: "ASSIGN", ...w }, ctx),
      ).rejects.toThrow(WorkflowError);
      await performWorkflowAction(
        rep,
        bookingId,
        { action: "RECORD_CONSENT", confirmed: "yes" },
        ctx,
      );
      const consent = await owner.consentRecord.findFirstOrThrow({
        where: { bookingId, type: "PRACTITIONER_SHARE" },
      });
      expect(consent.source).toBe("CALL");
      expect(consent.recordedByUserId).toBe(rep.kind === "user" ? rep.userId : null);
      await performWorkflowAction(rep, bookingId, { action: "ASSIGN", ...w }, ctx);
      expect(await statusOf(bookingId)).toBe("PRACTITIONER_ASSIGNED");
    });

    it("staff reschedule goes RESCHEDULED -> AVAILABILITY_CHECKED and clears the practitioner", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "MARK_RESCHEDULED", newDate: dateInDays(5), newTimeSlot: "EVENING" },
        ctx,
      );
      const b = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(b.status).toBe("AVAILABILITY_CHECKED");
      expect(b.assignedPractitionerId).toBeNull();
      expect(b.arrivalWindowStart).toBeNull();
      expect(b.preferredTimeSlot).toBe("EVENING");
      const statuses = (
        await owner.bookingEvent.findMany({
          where: { bookingId: s.bookingId, type: "STATUS_CHANGED" },
          orderBy: { createdAt: "asc" },
        })
      ).map((e) => e.toStatus);
      expect(statuses.slice(-2)).toEqual(["RESCHEDULED", "AVAILABILITY_CHECKED"]);
      expect(await owner.customerCharge.count()).toBe(0);
    });

    it("a fee outside the guidance is allowed but audit-logged", async () => {
      const s = await setup();
      await performWorkflowAction(s.rep, s.bookingId, { action: "CLAIM" }, ctx);
      const res = await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "SET_FEE", feeRupees: "5000" },
        ctx,
      );
      expect(res.feeCheck).toBe("ABOVE_GUIDANCE");
      expect(
        await owner.auditLog.count({ where: { action: "booking.fee_outside_guidance" } }),
      ).toBe(1);
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "SET_FEE", feeRupees: "0" }, ctx),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe("assignment eligibility", () => {
    async function readyForAssignment() {
      const s = await setup();
      await performWorkflowAction(s.rep, s.bookingId, { action: "CLAIM" }, ctx);
      await performWorkflowAction(s.rep, s.bookingId, { action: "MARK_AVAILABILITY_CHECKED" }, ctx);
      return s;
    }

    it("refuses an ineligible practitioner even with a forged request", async () => {
      const s = await readyForAssignment();
      // Not approved for the service and not covering the pin code.
      const other = await makePractitioner({ pinCodes: ["110002"] });
      const forged = {
        action: "ASSIGN",
        ...windowFor(other.profile.id),
        availabilityOverride: "yes",
      };
      await expect(performWorkflowAction(s.rep, s.bookingId, forged, ctx)).rejects.toThrow(
        WorkflowError,
      );
      // Unverified practitioner.
      const unverified = await makePractitioner({ verified: false });
      await expect(
        performWorkflowAction(
          s.rep,
          s.bookingId,
          { ...forged, practitionerId: unverified.profile.id },
          ctx,
        ),
      ).rejects.toThrow(WorkflowError);
      // Unknown id.
      await expect(
        performWorkflowAction(
          s.rep,
          s.bookingId,
          { ...forged, practitionerId: "00000000-0000-4000-8000-000000000000" },
          ctx,
        ),
      ).rejects.toThrow(ValidationError);
      expect(await statusOf(s.bookingId)).toBe("AVAILABILITY_CHECKED");
      const list = await getEligiblePractitioners(s.rep, s.bookingId);
      expect(list.find((e) => e.practitionerId === other.profile.id)?.eligible).toBe(false);
      expect(list.find((e) => e.practitionerId === s.practitioner.profile.id)?.eligible).toBe(true);
    });

    it("a practitioner suspended after the list was shown cannot be assigned", async () => {
      const s = await readyForAssignment();
      await owner.practitionerProfile.update({
        where: { id: s.practitioner.profile.id },
        data: { status: "SUSPENDED" },
      });
      await expect(
        performWorkflowAction(
          s.rep,
          s.bookingId,
          { action: "ASSIGN", ...windowFor(s.practitioner.profile.id) },
          ctx,
        ),
      ).rejects.toThrow(WorkflowError);
    });

    it("refuses an overlapping visit (travel buffer included)", async () => {
      const s = await readyForAssignment();
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "ASSIGN", ...windowFor(s.practitioner.profile.id) },
        ctx,
      );
      const second = await createBookingRequest(
        GUEST,
        bookingInput({ serviceId: s.service.id, contactMobile: "91234 56789" }),
      );
      await performWorkflowAction(s.rep, second.bookingId, { action: "CLAIM" }, ctx);
      await performWorkflowAction(
        s.rep,
        second.bookingId,
        { action: "MARK_AVAILABILITY_CHECKED" },
        ctx,
      );
      await expect(
        performWorkflowAction(
          s.rep,
          second.bookingId,
          {
            action: "ASSIGN",
            ...windowFor(s.practitioner.profile.id),
            windowStart: "11:15",
            windowEnd: "12:00",
          },
          ctx,
        ),
      ).rejects.toThrow(WorkflowError);
    });

    it("an unavailable time needs the 'agreed by phone' tick, which is audit-logged", async () => {
      const s = await readyForAssignment();
      const w = {
        action: "ASSIGN",
        ...windowFor(s.practitioner.profile.id),
        windowStart: "05:00",
        windowEnd: "05:45",
      };
      await expect(performWorkflowAction(s.rep, s.bookingId, w, ctx)).rejects.toThrow(
        ValidationError,
      );
      await performWorkflowAction(s.rep, s.bookingId, { ...w, availabilityOverride: "yes" }, ctx);
      expect(
        await owner.auditLog.count({ where: { action: "booking.assign_availability_override" } }),
      ).toBe(1);
    });
  });

  describe("change requests and charges", () => {
    async function customerAsks(bookingId: string, type: "CANCEL" | "RESCHEDULE") {
      await insertCustomerChangeRequest(
        GUEST,
        bookingId,
        type === "CANCEL" ? { type } : { type, newDate: dateInDays(6), newTimeSlot: "AFTERNOON" },
        new Date(),
      );
      return owner.changeRequest.findFirstOrThrow({ where: { bookingId, status: "OPEN", type } });
    }

    it("no charge when the customer asked before CONFIRMED", async () => {
      const s = await setup();
      const cr = await customerAsks(s.bookingId, "CANCEL");
      const res = await handleChangeRequest(
        s.rep,
        { changeRequestId: cr.id, decision: "APPLY" },
        ctx,
      );
      expect(res.chargePaise).toBe(0);
      expect(await statusOf(s.bookingId)).toBe("CANCELLED");
      expect(await owner.customerCharge.count()).toBe(0);
    });

    it("a PENDING charge when the customer asks to cancel after CONFIRMED", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      const cr = await customerAsks(s.bookingId, "CANCEL");
      const inbox = await listChangeRequestInbox(s.rep);
      expect(inbox[0]).toMatchObject({
        id: cr.id,
        chargePaise: DEFAULT_SETTINGS.cancellationChargePaise,
      });
      await handleChangeRequest(s.rep, { changeRequestId: cr.id, decision: "APPLY" }, ctx);
      const charge = await owner.customerCharge.findFirstOrThrow({
        where: { bookingId: s.bookingId },
      });
      expect(charge).toMatchObject({
        type: "CANCELLATION",
        amountPaise: 10_000,
        status: "PENDING",
        changeRequestId: cr.id,
      });
      const b = await owner.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
      expect(b).toMatchObject({
        status: "CANCELLED",
        cancelReason: "CUSTOMER_REQUEST",
        cancelledBy: "CUSTOMER",
      });
    });

    it("a rescheduling charge after CONFIRMED, and the booking returns to availability checked", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      const cr = await customerAsks(s.bookingId, "RESCHEDULE");
      await handleChangeRequest(s.rep, { changeRequestId: cr.id, decision: "APPLY" }, ctx);
      expect(await statusOf(s.bookingId)).toBe("AVAILABILITY_CHECKED");
      const charge = await owner.customerCharge.findFirstOrThrow({
        where: { bookingId: s.bookingId },
      });
      expect(charge).toMatchObject({ type: "RESCHEDULE", amountPaise: 5_000, status: "PENDING" });
    });

    it("never a charge when staff cancel or reschedule, even after CONFIRMED", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      await performWorkflowAction(
        s.rep,
        s.bookingId,
        { action: "CANCEL", reason: "CUSTOMER_REQUEST" },
        ctx,
      );
      expect(await statusOf(s.bookingId)).toBe("CANCELLED");
      expect(await owner.customerCharge.count()).toBe(0);
    });

    it("a rejected request creates no charge, and a handled request cannot be applied again", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      const cr = await customerAsks(s.bookingId, "CANCEL");
      await handleChangeRequest(s.rep, { changeRequestId: cr.id, decision: "REJECT" }, ctx);
      await expect(
        handleChangeRequest(s.rep, { changeRequestId: cr.id, decision: "APPLY" }, ctx),
      ).rejects.toThrow(WorkflowError);
      expect(await owner.customerCharge.count()).toBe(0);
      expect(await statusOf(s.bookingId)).toBe("CONFIRMED");
    });

    it("only an ADMIN with a fresh 2FA code can waive a charge", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      const cr = await customerAsks(s.bookingId, "CANCEL");
      await handleChangeRequest(s.rep, { changeRequestId: cr.id, decision: "APPLY" }, ctx);
      const charge = await owner.customerCharge.findFirstOrThrow({});

      const now = new Date();
      await expect(
        waiveCharge(s.rep, { chargeId: charge.id, reason: "Goodwill", totpCode: "123456" }, ctx),
      ).rejects.toThrow(ForbiddenError);
      const adminAccount = await makeAccount("ADMIN");
      const signedIn = await signInWithMfa(adminAccount.email, now);
      await expect(
        waiveCharge(
          signedIn.actor,
          { chargeId: charge.id, reason: "Goodwill", totpCode: "000000" },
          ctx,
          now,
        ),
      ).rejects.toThrow(FreshTotpError);
      const later = new Date(now.getTime() + 60_000);
      await waiveCharge(
        signedIn.actor,
        {
          chargeId: charge.id,
          reason: "Goodwill gesture",
          totpCode: await totpAt(signedIn.secret, later),
        },
        ctx,
        later,
      );
      const after = await owner.customerCharge.findUniqueOrThrow({ where: { id: charge.id } });
      expect(after.status).toBe("WAIVED");
      expect(after.waiverReason).toBe("Goodwill gesture");
      expect(await owner.auditLog.count({ where: { action: "charge.waive" } })).toBe(1);
      expect(await listPendingCharges(signedIn.actor)).toHaveLength(0);
    });
  });

  describe("audit trail for contact views", () => {
    it("writes an entry for every address and every mobile view", async () => {
      const s = await setup();
      await getBookingDetailForStaff(s.rep, s.bookingId, ctx);
      const addr = await revealBookingContact(
        s.rep,
        { bookingId: s.bookingId, field: "address" },
        ctx,
      );
      expect(addr).toMatchObject({ field: "address", addressLine: "House 12, Test Street" });
      await revealBookingContact(s.rep, { bookingId: s.bookingId, field: "address" }, ctx);
      const mob = await revealBookingContact(
        s.admin,
        { bookingId: s.bookingId, field: "mobile" },
        ctx,
      );
      expect(mob).toEqual({ field: "mobile", mobileE164: "+919876543210" });
      const actions = (
        await owner.auditLog.findMany({
          where: { targetId: s.bookingId },
          orderBy: { createdAt: "asc" },
        })
      ).map((a) => `${a.action}:${a.actorRole}`);
      expect(actions).toEqual([
        "booking.view_details:REPRESENTATIVE",
        "booking.view_address:REPRESENTATIVE",
        "booking.view_address:REPRESENTATIVE",
        "booking.view_mobile:ADMIN",
      ]);
    });

    it("the opened request and the queue carry no address or mobile number", async () => {
      const s = await setup();
      const detail = await getBookingDetailForStaff(s.rep, s.bookingId, ctx);
      const queue = await listRequestQueue(s.rep, {});
      const dump = JSON.stringify({ detail, queue });
      expect(dump).not.toContain("House 12");
      expect(dump).not.toContain("9876543210");
      expect(dump).not.toContain("ring twice");
      expect(detail?.concernText).toBe("Knee pain for three months");
    });

    it("the message helper has no address, mobile or health text, and logging writes a CommunicationLog", async () => {
      const s = await setup();
      const drafts = await getMessageDrafts(s.rep, s.bookingId);
      const dump = JSON.stringify(drafts);
      for (const secret of ["House 12", "9876543210", "Knee pain", "Knee surgery"]) {
        expect(dump).not.toContain(secret);
      }
      await logMessageSent(s.rep, {
        bookingId: s.bookingId,
        template: "REQUEST_RECEIVED",
        channel: "WHATSAPP",
      });
      expect(await owner.communicationLog.count({ where: { bookingId: s.bookingId } })).toBe(1);
    });
  });

  describe("queue", () => {
    it("lists open requests oldest first, with filters", async () => {
      const s = await setup();
      const second = await createBookingRequest(
        GUEST,
        bookingInput({
          serviceId: s.service.id,
          contactMobile: "91234 56789",
          concernText: "chest pain since morning",
        }),
      );
      const all = await listRequestQueue(s.rep, {});
      expect(all.map((q) => q.id)).toEqual([s.bookingId, second.bookingId]);
      expect((await listRequestQueue(s.rep, { flag: "urgent" })).map((q) => q.id)).toEqual([
        second.bookingId,
      ]);
      expect(await listRequestQueue(s.rep, { area: "110001" })).toHaveLength(2);
      expect(await listRequestQueue(s.rep, { area: "test loc" })).toHaveLength(2);
      expect(await listRequestQueue(s.rep, { area: "Gurugram" })).toHaveLength(0);
      await performWorkflowAction(s.rep, s.bookingId, { action: "CANCEL", reason: "OTHER" }, ctx);
      expect((await listRequestQueue(s.rep, {})).map((q) => q.id)).toEqual([second.bookingId]);
      expect(await listRequestQueue(s.rep, { status: "CANCELLED" })).toHaveLength(1);
    });
  });

  describe("role boundaries", () => {
    it("customers, practitioners and guests cannot use the operations panel", async () => {
      const s = await setup();
      const { actor: customer } = await makeUser("CUSTOMER");
      for (const actor of [GUEST, customer, s.practitioner.actor]) {
        await expect(listRequestQueue(actor, {})).rejects.toThrow(ForbiddenError);
        await expect(getBookingDetailForStaff(actor, s.bookingId, ctx)).rejects.toThrow(
          ForbiddenError,
        );
        await expect(
          revealBookingContact(actor, { bookingId: s.bookingId, field: "mobile" }, ctx),
        ).rejects.toThrow(ForbiddenError);
        await expect(
          performWorkflowAction(actor, s.bookingId, { action: "CLAIM" }, ctx),
        ).rejects.toThrow(ForbiddenError);
      }
      expect(
        await owner.auditLog.count({ where: { action: { startsWith: "booking.view" } } }),
      ).toBe(0);
    });

    it("staff without two-factor are refused", async () => {
      const s = await setup();
      const noMfa: Actor = { ...(s.rep as Extract<Actor, { kind: "user" }>), mfa: false };
      await expect(listRequestQueue(noMfa, {})).rejects.toThrow(ForbiddenError);
      await expect(
        performWorkflowAction(noMfa, s.bookingId, { action: "CLAIM" }, ctx),
      ).rejects.toThrow(NotFoundError);
      await expect(
        revealBookingContact(noMfa, { bookingId: s.bookingId, field: "address" }, ctx),
      ).rejects.toThrow(NotFoundError);
    });

    it("a REPRESENTATIVE cannot do any ADMIN-only management, even by calling it directly", async () => {
      const s = await setup();
      const rep = s.rep;
      const uid = "00000000-0000-4000-8000-000000000000";
      const refused: (() => Promise<unknown>)[] = [
        // Settings
        () => getSettingsForAdmin(rep),
        () => updateSettings(rep, { ...DEFAULT_SETTINGS, totpCode: "123456" }, ctx),
        // Roles and access
        () => changeUserRole(rep, { userId: uid, role: "ADMIN", totpCode: "123456" }, ctx),
        () => setUserActive(rep, { userId: uid, active: "false", totpCode: "123456" }, ctx),
        () =>
          inviteStaff(
            rep,
            { email: "x@example.test", name: "X Person", role: "ADMIN", totpCode: "123456" },
            ctx,
          ),
        // Practitioner verification
        () =>
          changePractitionerStatus(
            rep,
            { practitionerId: s.practitioner.profile.id, status: "VERIFIED", totpCode: "123456" },
            ctx,
          ),
        // Charges
        () => waiveCharge(rep, { chargeId: uid, reason: "x x x", totpCode: "123456" }, ctx),
        () => listPendingCharges(rep),
        // Services and concerns
        () =>
          createService(rep, {
            slug: "x-service",
            name: "X service",
            description: "x",
            visibilityRule: "ALWAYS",
            defaultDurationMinutes: 60,
          }),
        () => listConcernsForAdmin(rep),
        () => saveConcern(rep, { slug: "x", label: "X concern", isActive: "true" }, ctx),
        // Reconciliation, audit log, contact messages, data requests
        () => listCompletedVisits(rep),
        () => exportCompletedVisitsCsv(rep, {}, ctx),
        () => listAuditLog(rep),
        () => listContactMessages(rep),
        () => listDataRequests(rep, ctx),
      ];
      for (const call of refused) await expect(call()).rejects.toThrow(ForbiddenError);
      expect(
        await owner.auditLog.count({
          where: { actorRole: "REPRESENTATIVE", action: { not: { startsWith: "booking." } } },
        }),
      ).toBe(0);
    });

    it("operations staff can use the issues inbox; practitioners cannot", async () => {
      const s = await setup();
      await createStaffTask(
        s.rep,
        { type: "PRACTITIONER_ISSUE", note: "Practitioner reported a flat tyre" },
        ctx,
      );
      expect(await listOpenStaffTasks(s.admin)).toHaveLength(1);
      await expect(listOpenStaffTasks(s.practitioner.actor)).rejects.toThrow(ForbiddenError);
    });
  });

  describe("admin management", () => {
    it("settings need a fresh 2FA code and every change is audit-logged", async () => {
      const now = new Date();
      const adminAccount = await makeAccount("ADMIN");
      const { actor, secret } = await signInWithMfa(adminAccount.email, now);
      await expect(
        updateSettings(
          actor,
          { ...DEFAULT_SETTINGS, travelBufferMinutes: 45, totpCode: "000000" },
          ctx,
          now,
        ),
      ).rejects.toThrow(FreshTotpError);
      const later = new Date(now.getTime() + 60_000);
      const saved = await updateSettings(
        actor,
        { ...DEFAULT_SETTINGS, travelBufferMinutes: 45, totpCode: await totpAt(secret, later) },
        ctx,
        later,
      );
      expect(saved.travelBufferMinutes).toBe(45);
      expect(await owner.auditLog.count({ where: { action: "setting.update" } })).toBe(1);
      await expect(
        updateSettings(
          actor,
          { ...DEFAULT_SETTINGS, visibilityHoursBefore: 500, totpCode: "1" },
          ctx,
          later,
        ),
      ).rejects.toThrow(ValidationError);
    });

    it("the concern list rejects wet cupping", async () => {
      const { actor } = await makeUser("ADMIN");
      await expect(
        saveConcern(actor, { slug: "hijama", label: "Hijama", isActive: "true" }, ctx),
      ).rejects.toThrow();
      await saveConcern(actor, { slug: "knee-pain", label: "Knee pain", isActive: "true" }, ctx);
      expect((await listConcernsForAdmin(actor)).map((c) => c.slug)).toEqual(["knee-pain"]);
    });

    it("the reconciliation CSV neutralises formulas and is audit-logged", async () => {
      const s = await setup();
      await confirmBooking(s.rep, s.bookingId, s.practitioner.profile.id);
      await owner.booking.update({
        where: { id: s.bookingId },
        data: { status: "COMPLETED", completedAt: new Date(Date.now() - HOUR) },
      });
      await owner.visitPayment.create({
        data: {
          bookingId: s.bookingId,
          amountPaise: 120_000,
          method: "UPI",
          collectedAt: new Date(),
          recordedByUserId: s.practitioner.user.id,
          note: '=HYPERLINK("http://x")',
        },
      });
      const { csv } = await exportCompletedVisitsCsv(s.admin, {}, ctx);
      expect(csv).toContain('"\'=HYPERLINK(""http://x"")"');
      expect(csv).toContain('"1200.00"');
      expect(await owner.auditLog.count({ where: { action: "reconciliation.export" } })).toBe(1);
      const list = await listCompletedVisits(s.admin);
      expect(list.totalCollectedPaise).toBe(120_000);
    });
  });
});
