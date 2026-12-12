/**
 * Part 8: practitioner portal and visit completion. Calls the repositories
 * the server actions call, as a forged request would: ownership, the
 * visibility window, start and complete time limits, service approval,
 * payment records, visit notes and DTOs without ciphertext.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GUEST, type Actor } from "@/server/authz/actor";
import { ForbiddenError, NotFoundError, ValidationError, WorkflowError } from "@/server/errors";
import { features } from "@/server/features";
import { getBookingDetailForStaff, performWorkflowAction } from "@/server/repositories/bookingOps";
import { listBookingsForPractitioner } from "@/server/repositories/bookings";
import { listOpenStaffTasks } from "@/server/repositories/staffTasks";
import {
  addVisitNote,
  completeVisit,
  getVisitForPractitioner,
  listVisitNotesForAdmin,
  raiseVisitIssue,
  startVisit,
} from "@/server/repositories/visits";
import { NO_CONTEXT } from "@/server/requestContext";
import { createBookingRequest } from "@/server/services/bookingService";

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
const MIN = 60_000;
const H = 60 * MIN;
const CIPHERTEXT = /v1\.[A-Za-z0-9_-]{1,32}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;

async function setup() {
  await makeCoverage("110001");
  const service = await makeService("physiotherapy-home-visit");
  const other = await makeService("chiropractic-care");
  const { actor: rep } = await makeUser("REPRESENTATIVE");
  const { actor: admin, user: adminUser } = await makeUser("ADMIN");
  const p = await makePractitioner();
  const p2 = await makePractitioner();
  for (const prac of [p, p2]) {
    await owner.serviceApproval.create({
      data: {
        practitionerId: prac.profile.id,
        serviceId: service.id,
        approvedByUserId: adminUser.id,
      },
    });
    for (let weekday = 0; weekday < 7; weekday++) {
      await owner.availabilityRule.create({
        data: {
          practitionerId: prac.profile.id,
          weekday,
          startMinute: 6 * 60,
          endMinute: 22 * 60,
          updatedByUserId: prac.user.id,
        },
      });
    }
  }
  const booking = await createBookingRequest(
    GUEST,
    bookingInput({ serviceId: service.id, preferredDate: dateInDays(3) }),
  );
  return { service, other, rep, admin, p, p2, bookingId: booking.bookingId };
}

/** Request received -> Confirmed through the real operations workflow (window 10:00-11:00 IST). */
async function confirm(rep: Actor, bookingId: string, practitionerId: string) {
  await performWorkflowAction(rep, bookingId, { action: "CLAIM" }, ctx);
  await performWorkflowAction(rep, bookingId, { action: "SET_FEE", feeRupees: "1200" }, ctx);
  await performWorkflowAction(rep, bookingId, { action: "MARK_AVAILABILITY_CHECKED" }, ctx);
  await performWorkflowAction(
    rep,
    bookingId,
    {
      action: "ASSIGN",
      practitionerId,
      windowDate: dateInDays(3),
      windowStart: "10:00",
      windowEnd: "11:00",
    },
    ctx,
  );
  await performWorkflowAction(
    rep,
    bookingId,
    { action: "RECORD_ACCEPTANCE", confirmed: "yes" },
    ctx,
  );
  await performWorkflowAction(rep, bookingId, { action: "CONFIRM" }, ctx);
  const b = await owner.booking.findUniqueOrThrow({ where: { id: bookingId } });
  return { start: b.arrivalWindowStart!, end: b.arrivalWindowEnd! };
}

/** "YYYY-MM-DDTHH:MM" in India time for an instant. */
function istLocal(d: Date): string {
  return new Date(d.getTime() + 5.5 * H).toISOString().slice(0, 16);
}

function paidInput(serviceId: string, at: Date) {
  return {
    outcome: "SERVICE_PROVIDED",
    deliveredServiceId: serviceId,
    paymentCollected: "yes",
    amountRupees: "1200",
    method: "UPI",
    collectedAt: istLocal(at),
    paymentNote: "UPI ref 123",
  };
}

const suitable = { suitabilityConfirmed: "yes" };

const statusOf = async (id: string) =>
  (await owner.booking.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;

/** Every string anywhere in a value. */
function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object" && !(v instanceof Date)) return Object.values(v).flatMap(strings);
  return [];
}

describe.runIf(dbAvailable)("practitioner portal and visits (Part 8)", () => {
  beforeEach(resetDb);
  afterEach(() => vi.restoreAllMocks());

  it("the assigned practitioner starts and completes a confirmed visit with a payment record", async () => {
    const s = await setup();
    const w = await confirm(s.rep, s.bookingId, s.p.profile.id);

    const before = await getVisitForPractitioner(
      s.p.actor,
      s.bookingId,
      new Date(w.start.getTime() - 30 * MIN),
    );
    expect(before?.start?.allowed).toBe(true);
    expect(before?.quotedFeePaise).toBe(120_000);

    await startVisit(s.p.actor, s.bookingId, suitable, ctx, new Date(w.start.getTime() - 30 * MIN));
    expect(await statusOf(s.bookingId)).toBe("VISIT_IN_PROGRESS");

    const during = await getVisitForPractitioner(
      s.p.actor,
      s.bookingId,
      new Date(w.start.getTime() + 30 * MIN),
    );
    expect(during?.complete?.allowed).toBe(true);
    expect(during?.approvedServices.map((x) => x.id)).toEqual([s.service.id]);

    const doneAt = new Date(w.start.getTime() + 50 * MIN);
    await completeVisit(
      s.p.actor,
      s.bookingId,
      paidInput(s.service.id, new Date(w.start.getTime() + 45 * MIN)),
      ctx,
      doneAt,
    );

    const b = await owner.booking.findUniqueOrThrow({
      where: { id: s.bookingId },
      include: { payment: true },
    });
    expect(b.status).toBe("COMPLETED");
    expect(b.completedAt).toEqual(doneAt);
    expect(b.visitOutcome).toBe("SERVICE_PROVIDED");
    expect(b.deliveredServiceId).toBe(s.service.id);
    expect(b.payment).toMatchObject({
      amountPaise: 120_000,
      method: "UPI",
      note: "UPI ref 123",
      recordedByUserId: s.p.user.id,
      noPaymentReason: null,
    });

    const events = await owner.bookingEvent.findMany({
      where: { bookingId: s.bookingId },
      orderBy: { createdAt: "asc" },
    });
    const statusEvents = events.filter((e) => e.type === "STATUS_CHANGED");
    expect(statusEvents.slice(-2).map((e) => [e.fromStatus, e.toStatus])).toEqual([
      ["CONFIRMED", "VISIT_IN_PROGRESS"],
      ["VISIT_IN_PROGRESS", "COMPLETED"],
    ]);
    expect(statusEvents.at(-2)?.metadata).toMatchObject({
      action: "START_VISIT",
      suitabilityConfirmed: true,
    });
    expect(events.some((e) => e.type === "PAYMENT_RECORDED")).toBe(true);
    expect(
      await owner.auditLog.count({ where: { action: { in: ["visit.start", "visit.complete"] } } }),
    ).toBe(2);

    const staff = await getBookingDetailForStaff(s.rep, s.bookingId, ctx);
    expect(staff?.visit.payment?.amountPaise).toBe(120_000);
    expect(staff?.visit.outcome).toBe("SERVICE_PROVIDED");
  });

  describe("ownership", () => {
    it("another practitioner cannot open or act on the visit, by URL or direct call", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      const at = new Date(w.start.getTime() - 10 * MIN);

      expect(await getVisitForPractitioner(s.p2.actor, s.bookingId, at)).toBeNull();
      expect(await listBookingsForPractitioner(s.p2.actor, at)).toEqual([]);
      await expect(startVisit(s.p2.actor, s.bookingId, suitable, ctx, at)).rejects.toThrow(
        NotFoundError,
      );
      await expect(
        completeVisit(s.p2.actor, s.bookingId, paidInput(s.service.id, at), ctx, at),
      ).rejects.toThrow(NotFoundError);
      await expect(
        raiseVisitIssue(
          s.p2.actor,
          s.bookingId,
          { kind: "ADDRESS_PROBLEM", note: "Wrong house" },
          ctx,
        ),
      ).rejects.toThrow(NotFoundError);
      vi.spyOn(features, "visitNotesEnabled").mockReturnValue(true);
      await expect(
        addVisitNote(s.p2.actor, s.bookingId, { note: "Hello there" }, ctx, at),
      ).rejects.toThrow(NotFoundError);
      expect(await statusOf(s.bookingId)).toBe("CONFIRMED");
      expect(await owner.staffTask.count()).toBe(0);
      expect(await owner.auditLog.count({ where: { actorUserId: s.p2.user.id } })).toBe(0);
    });

    it("other roles cannot start or complete visits", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      const at = new Date(w.start.getTime() - 10 * MIN);
      const { actor: customer } = await makeUser("CUSTOMER");
      for (const actor of [s.rep, s.admin, customer, GUEST]) {
        await expect(startVisit(actor, s.bookingId, suitable, ctx, at)).rejects.toThrow(
          ForbiddenError,
        );
        await expect(getVisitForPractitioner(actor, s.bookingId, at)).rejects.toThrow(
          ForbiddenError,
        );
      }
      // The staff workflow does not accept practitioner steps.
      await expect(
        performWorkflowAction(s.rep, s.bookingId, { action: "START_VISIT" }, ctx),
      ).rejects.toThrow(ValidationError);
      expect(await statusOf(s.bookingId)).toBe("CONFIRMED");
    });

    it("a malformed or unknown id is a 404", async () => {
      const s = await setup();
      await expect(startVisit(s.p.actor, "not-a-uuid", suitable, ctx)).rejects.toThrow(
        NotFoundError,
      );
      await expect(
        startVisit(s.p.actor, "33333333-3333-4333-8333-333333333333", suitable, ctx),
      ).rejects.toThrow(NotFoundError);
      expect(await getVisitForPractitioner(s.p.actor, "not-a-uuid")).toBeNull();
    });
  });

  describe("visibility", () => {
    it("address and mobile are hidden outside the window, shown inside with a maps link", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);

      for (const at of [new Date(w.start.getTime() - 25 * H), new Date(w.end.getTime() + 13 * H)]) {
        const v = await getVisitForPractitioner(s.p.actor, s.bookingId, at);
        expect(v?.detailsAvailable).toBe(false);
        expect(v?.visitDetails).toBeNull();
        const json = JSON.stringify(v);
        expect(json).not.toContain("House 12");
        expect(json).not.toContain("98765");
        expect(json).not.toContain("Knee surgery");
        expect(json).not.toContain("Asha");
      }
      expect(await owner.auditLog.count({ where: { action: "booking.view_contact" } })).toBe(0);

      const inside = await getVisitForPractitioner(
        s.p.actor,
        s.bookingId,
        new Date(w.start.getTime() - 2 * H),
      );
      expect(inside?.visitDetails).toMatchObject({
        patientName: "Asha Test",
        patientAgeBand: "AGE_60_PLUS",
        contactMobileE164: "+919876543210",
        addressLine: "House 12, Test Street",
        landmark: "Near the test park",
        accessInstructions: "Second floor, ring twice",
        concernText: "Knee pain for three months",
        existingCondition: "Knee surgery in 2024",
      });
      const url = new URL(inside!.visitDetails!.mapsUrl);
      expect(url.origin).toBe("https://www.google.com");
      expect(url.searchParams.get("query")).toContain("House 12, Test Street");
      expect(await owner.auditLog.count({ where: { action: "booking.view_contact" } })).toBe(1);
    });

    it("the visits list never carries customer details", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      const list = await listBookingsForPractitioner(s.p.actor, new Date(w.start.getTime() - H));
      expect(list).toHaveLength(1);
      expect(list[0]?.detailsAvailable).toBe(true);
      expect(list[0]?.visitDetails).toBeNull();
      expect(JSON.stringify(list)).not.toContain("House 12");
    });

    it("nothing is shown before sharing consent, and only a summary before Confirmed", async () => {
      const s = await setup();
      const noConsent = await createBookingRequest(
        GUEST,
        bookingInput({
          serviceId: s.service.id,
          practitionerShareConsent: false,
          contactMobile: "9123456780",
        }),
      );
      const start = new Date(Date.now() + 2 * H);
      await owner.booking.update({
        where: { id: noConsent.bookingId },
        data: {
          status: "CONFIRMED",
          assignedPractitionerId: s.p.profile.id,
          arrivalWindowStart: start,
          arrivalWindowEnd: new Date(start.getTime() + H),
        },
      });
      expect(await getVisitForPractitioner(s.p.actor, noConsent.bookingId)).toBeNull();
      await expect(
        startVisit(
          s.p.actor,
          noConsent.bookingId,
          suitable,
          ctx,
          new Date(start.getTime() - 10 * MIN),
        ),
      ).rejects.toThrow(NotFoundError);

      await owner.booking.update({
        where: { id: s.bookingId },
        data: {
          status: "PRACTITIONER_ASSIGNED",
          assignedPractitionerId: s.p.profile.id,
          practitionerShareConsentAt: new Date(),
          arrivalWindowStart: start,
          arrivalWindowEnd: new Date(start.getTime() + H),
        },
      });
      const assigned = await getVisitForPractitioner(s.p.actor, s.bookingId);
      expect(assigned?.visitDetails).toBeNull();
      expect(assigned?.quotedFeePaise).toBeNull();
      expect(assigned?.start).toBeNull();
    });
  });

  describe("time limits", () => {
    it("start is allowed only from 60 minutes before the window until 2 hours after it", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await expect(
        startVisit(s.p.actor, s.bookingId, suitable, ctx, new Date(w.start.getTime() - 61 * MIN)),
      ).rejects.toThrow(WorkflowError);
      await expect(
        startVisit(s.p.actor, s.bookingId, suitable, ctx, new Date(w.end.getTime() + 2 * H + MIN)),
      ).rejects.toThrow(WorkflowError);
      const early = await getVisitForPractitioner(
        s.p.actor,
        s.bookingId,
        new Date(w.start.getTime() - 2 * H),
      );
      expect(early?.start).toMatchObject({
        allowed: false,
        opensAt: new Date(w.start.getTime() - H),
      });
      expect(await statusOf(s.bookingId)).toBe("CONFIRMED");

      // The suitability tick is required.
      const at = new Date(w.start.getTime() - 60 * MIN);
      await expect(startVisit(s.p.actor, s.bookingId, {}, ctx, at)).rejects.toThrow(
        ValidationError,
      );
      await expect(
        startVisit(s.p.actor, s.bookingId, { suitabilityConfirmed: "no" }, ctx, at),
      ).rejects.toThrow(ValidationError);
      await startVisit(s.p.actor, s.bookingId, suitable, ctx, at);
      // Not twice.
      await expect(startVisit(s.p.actor, s.bookingId, suitable, ctx, at)).rejects.toThrow(
        WorkflowError,
      );
    });

    it("follows the start settings", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await owner.setting.create({ data: { key: "startVisitMinutesBefore", value: 15 } });
      await expect(
        startVisit(s.p.actor, s.bookingId, suitable, ctx, new Date(w.start.getTime() - 30 * MIN)),
      ).rejects.toThrow(WorkflowError);
      await startVisit(
        s.p.actor,
        s.bookingId,
        suitable,
        ctx,
        new Date(w.start.getTime() - 10 * MIN),
      );
    });

    it("complete needs a started visit and is refused 24 hours after the window ends", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      const at = new Date(w.start.getTime());
      await expect(
        completeVisit(s.p.actor, s.bookingId, paidInput(s.service.id, at), ctx, at),
      ).rejects.toThrow(WorkflowError);
      await startVisit(s.p.actor, s.bookingId, suitable, ctx, at);
      const late = new Date(w.end.getTime() + 24 * H + MIN);
      await expect(
        completeVisit(
          s.p.actor,
          s.bookingId,
          paidInput(s.service.id, new Date(at.getTime() + 10 * MIN)),
          ctx,
          late,
        ),
      ).rejects.toThrow(WorkflowError);
      const view = await getVisitForPractitioner(s.p.actor, s.bookingId, late);
      expect(view?.complete?.allowed).toBe(false);
      expect(await statusOf(s.bookingId)).toBe("VISIT_IN_PROGRESS");
      await completeVisit(
        s.p.actor,
        s.bookingId,
        paidInput(s.service.id, new Date(at.getTime() + 10 * MIN)),
        ctx,
        new Date(w.end.getTime() + 23 * H),
      );
      expect(await statusOf(s.bookingId)).toBe("COMPLETED");
    });
  });

  describe("service approval and the completion record", () => {
    it("cannot complete for a service the practitioner is not approved for", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await startVisit(s.p.actor, s.bookingId, suitable, ctx, w.start);
      const at = new Date(w.start.getTime() + 30 * MIN);
      await expect(
        completeVisit(s.p.actor, s.bookingId, paidInput(s.other.id, at), ctx, at),
      ).rejects.toThrow(ValidationError);
      // A revoked approval no longer counts either.
      await owner.serviceApproval.updateMany({
        where: { practitionerId: s.p.profile.id },
        data: { revokedAt: new Date() },
      });
      await expect(
        completeVisit(s.p.actor, s.bookingId, paidInput(s.service.id, at), ctx, at),
      ).rejects.toThrow(ValidationError);
      expect(await statusOf(s.bookingId)).toBe("VISIT_IN_PROGRESS");
      expect(await owner.visitPayment.count()).toBe(0);
    });

    it("cannot start once the approval for the booked service is revoked", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await owner.serviceApproval.updateMany({
        where: { practitionerId: s.p.profile.id },
        data: { revokedAt: new Date() },
      });
      await expect(startVisit(s.p.actor, s.bookingId, suitable, ctx, w.start)).rejects.toThrow(
        WorkflowError,
      );
    });

    it("records 'no payment collected' with a reason and an encrypted outcome reason", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await startVisit(s.p.actor, s.bookingId, suitable, ctx, w.start);
      const at = new Date(w.start.getTime() + 20 * MIN);
      await expect(
        completeVisit(
          s.p.actor,
          s.bookingId,
          {
            outcome: "NOT_SUITABLE_REFERRED",
            paymentCollected: "no",
            noPaymentReason: "Not treated",
          },
          ctx,
          at,
        ),
      ).rejects.toThrow(ValidationError);
      await completeVisit(
        s.p.actor,
        s.bookingId,
        {
          outcome: "NOT_SUITABLE_REFERRED",
          reason: "Swelling needs a hospital check",
          paymentCollected: "no",
          noPaymentReason: "Not treated",
        },
        ctx,
        at,
      );
      const b = await owner.booking.findUniqueOrThrow({
        where: { id: s.bookingId },
        include: { payment: true },
      });
      expect(b.visitOutcomeNoteEnc).toMatch(CIPHERTEXT);
      expect(b.visitOutcomeNoteEnc).not.toContain("Swelling");
      expect(b.deliveredServiceId).toBeNull();
      expect(b.payment).toMatchObject({
        amountPaise: 0,
        method: null,
        collectedAt: null,
        noPaymentReason: "Not treated",
      });
      const view = await getVisitForPractitioner(
        s.p.actor,
        s.bookingId,
        new Date(at.getTime() + H),
      );
      expect(view?.outcomeReason).toBe("Swelling needs a hospital check");
      expect(view?.payment).toMatchObject({ collected: false, noPaymentReason: "Not treated" });
    });

    it("rejects client-sent statuses, prices or ids in the completion form", async () => {
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await startVisit(s.p.actor, s.bookingId, suitable, ctx, w.start);
      const at = new Date(w.start.getTime() + 20 * MIN);
      for (const extra of [
        { status: "COMPLETED" },
        { quotedFeePaise: "1" },
        { practitionerId: s.p2.profile.id },
      ]) {
        await expect(
          completeVisit(
            s.p.actor,
            s.bookingId,
            { ...paidInput(s.service.id, at), ...extra },
            ctx,
            at,
          ),
        ).rejects.toThrow(ValidationError);
      }
    });
  });

  describe("raise an issue", () => {
    it("creates a StaffTask for operations without changing the status", async () => {
      const s = await setup();
      await confirm(s.rep, s.bookingId, s.p.profile.id);
      await raiseVisitIssue(
        s.p.actor,
        s.bookingId,
        { kind: "SAFETY_CONCERN", note: "Aggressive dog at the gate" },
        ctx,
      );
      expect(await statusOf(s.bookingId)).toBe("CONFIRMED");
      const task = await owner.staffTask.findFirstOrThrow();
      expect(task).toMatchObject({
        type: "PRACTITIONER_ISSUE",
        issueKind: "SAFETY_CONCERN",
        bookingId: s.bookingId,
        status: "OPEN",
      });
      expect(task.noteEnc).not.toContain("dog");
      const inbox = await listOpenStaffTasks(s.rep);
      expect(inbox[0]).toMatchObject({
        issueKind: "SAFETY_CONCERN",
        note: "Aggressive dog at the gate",
      });
      await expect(
        raiseVisitIssue(s.p.actor, s.bookingId, { kind: "BROKEN_LEG", note: "x y z" }, ctx),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe("visit notes", () => {
    it("are hidden entirely when VISIT_NOTES_ENABLED is off", async () => {
      vi.spyOn(features, "visitNotesEnabled").mockReturnValue(false);
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await startVisit(s.p.actor, s.bookingId, suitable, ctx, w.start);
      const at = new Date(w.start.getTime() + 20 * MIN);
      const v = await getVisitForPractitioner(s.p.actor, s.bookingId, at);
      expect(v?.notes).toBeNull();
      expect(v?.canAddNote).toBe(false);
      await expect(
        addVisitNote(s.p.actor, s.bookingId, { note: "Some note" }, ctx, at),
      ).rejects.toThrow(NotFoundError);
      await expect(
        listVisitNotesForAdmin(s.admin, { bookingId: s.bookingId }, ctx),
      ).rejects.toThrow(NotFoundError);
      await expect(
        completeVisit(
          s.p.actor,
          s.bookingId,
          { ...paidInput(s.service.id, at), visitNote: "Note" },
          ctx,
          at,
        ),
      ).rejects.toThrow(ValidationError);
      expect(await owner.visitNote.count()).toBe(0);
    });

    it("when on, are encrypted and visible only to the author and ADMIN (audit-logged)", async () => {
      vi.spyOn(features, "visitNotesEnabled").mockReturnValue(true);
      const s = await setup();
      const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
      await startVisit(s.p.actor, s.bookingId, suitable, ctx, w.start);
      const at = new Date(w.start.getTime() + 20 * MIN);
      await addVisitNote(s.p.actor, s.bookingId, { note: "Showed knee exercises" }, ctx, at);
      await completeVisit(
        s.p.actor,
        s.bookingId,
        { ...paidInput(s.service.id, at), visitNote: "Follow-up advised" },
        ctx,
        at,
      );

      const rows = await owner.visitNote.findMany();
      expect(rows).toHaveLength(2);
      for (const r of rows) expect(r.contentEnc).toMatch(CIPHERTEXT);

      const own = await getVisitForPractitioner(s.p.actor, s.bookingId, at);
      expect(own?.notes?.map((n) => n.content)).toEqual([
        "Showed knee exercises",
        "Follow-up advised",
      ]);

      // A representative cannot read visit notes; an ADMIN can, and each read is audit-logged.
      await expect(listVisitNotesForAdmin(s.rep, { bookingId: s.bookingId }, ctx)).rejects.toThrow(
        ForbiddenError,
      );
      const notes = await listVisitNotesForAdmin(s.admin, { bookingId: s.bookingId }, ctx);
      expect(notes.map((n) => n.content)).toEqual(["Showed knee exercises", "Follow-up advised"]);
      expect(
        await owner.auditLog.count({
          where: { action: "booking.view_visit_notes", targetId: s.bookingId },
        }),
      ).toBe(1);

      // Outside the visibility window the author no longer sees the note text.
      const later = await getVisitForPractitioner(
        s.p.actor,
        s.bookingId,
        new Date(w.end.getTime() + 13 * H),
      );
      expect(later?.notes).toEqual([]);
    });
  });

  it("practitioner DTOs carry no ciphertext, storage keys or internal ids", async () => {
    vi.spyOn(features, "visitNotesEnabled").mockReturnValue(true);
    const s = await setup();
    const w = await confirm(s.rep, s.bookingId, s.p.profile.id);
    await startVisit(s.p.actor, s.bookingId, suitable, ctx, w.start);
    const at = new Date(w.start.getTime() + 20 * MIN);
    await completeVisit(
      s.p.actor,
      s.bookingId,
      {
        outcome: "OTHER",
        reason: "Customer asked to stop early",
        paymentCollected: "no",
        noPaymentReason: "Asked to stop",
        visitNote: "Short visit",
      },
      ctx,
      at,
    );
    await raiseVisitIssue(
      s.p.actor,
      s.bookingId,
      { kind: "ADDRESS_PROBLEM", note: "Gate code wrong" },
      ctx,
    );
    const v = await getVisitForPractitioner(s.p.actor, s.bookingId, at);
    const list = await listBookingsForPractitioner(s.p.actor, at);
    for (const dto of [v, list]) {
      for (const str of strings(dto)) expect(str).not.toMatch(CIPHERTEXT);
      const json = JSON.stringify(dto);
      for (const key of [
        "Enc",
        "photoKey",
        "documentKeys",
        "guestAccessTokenHash",
        "userId",
        "contactName",
      ]) {
        expect(json).not.toContain(`"${key}`);
        expect(json).not.toMatch(new RegExp(`"\\w*${key}"`));
      }
    }
    expect(v?.outcomeReason).toBe("Customer asked to stop early");
  });
});
