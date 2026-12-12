/**
 * Authorization matrix (Part 3 requirement 14): every role (guest included)
 * x every policy action x own and other resources, asserting allow or deny.
 * The expected table is written out by hand: changing the policy means
 * changing this table on purpose.
 */
import { describe, expect, it } from "vitest";

import type { Role } from "@/generated/prisma/enums";

import { type Actor, GUEST } from "./actor";
import { type Action, ACTIONS, type ActionResources, authorize, authorizeOr404, can } from "./can";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

type ActorName = "GUEST" | Role;
const ACTOR_NAMES: ActorName[] = ["GUEST", "CUSTOMER", "PRACTITIONER", "REPRESENTATIVE", "ADMIN"];

function actorFor(name: ActorName): Actor {
  return name === "GUEST" ? GUEST : { kind: "user", userId: ME, role: name, mfa: true };
}

type Ownership = "own" | "other";

/** A resource that belongs to (or is assigned to, or is) the actor, or to someone else. */
function resourceFor<A extends Action>(action: A, ownership: Ownership): ActionResources[A] {
  const id = ownership === "own" ? ME : OTHER;
  const kind = RESOURCE_KIND[action];
  const r =
    kind === "booking"
      ? {
          type: "booking",
          customerUserId: id,
          assignedPractitionerUserId: id,
          practitionerAccess: "FULL",
          visitNotesEnabled: true,
        }
      : kind === "system"
        ? { type: "system" }
        : { type: kind, userId: id };
  return r as ActionResources[A];
}

const RESOURCE_KIND: Record<Action, "booking" | "user" | "practitioner" | "system"> = {
  "booking.read.own": "booking",
  "booking.read.assigned": "booking",
  "booking.read.staff": "booking",
  "booking.statusChange": "booking",
  "booking.assign": "booking",
  "booking.setFee": "booking",
  "booking.recordConsent": "booking",
  "change.apply": "booking",
  "charge.waive": "booking",
  "customerContact.read": "booking",
  "visit.start": "booking",
  "visit.complete": "booking",
  "visit.recordPayment": "booking",
  "visitNote.write": "booking",
  "visitNote.readOwn": "booking",
  "visitNote.readAdmin": "booking",
  "visit.raiseIssue": "booking",
  "practitioner.verify": "practitioner",
  "practitioner.readCredentialDocs": "practitioner",
  "practitioner.manage": "practitioner",
  "practitioner.readRecord": "practitioner",
  "practitioner.editProfile": "practitioner",
  "practitioner.editAvailability": "practitioner",
  "practitioner.list": "system",
  "service.manage": "system",
  "coverage.manage": "system",
  "settings.manage": "system",
  "user.invite": "system",
  "auditLog.read": "system",
  "user.changeRole": "user",
  "user.deactivate": "user",
  "booking.setService": "booking",
  "communication.log": "booking",
  "changeRequest.read": "system",
  "staffTask.manage": "system",
  "charge.read": "system",
  "concern.manage": "system",
  "contactMessage.read": "system",
  "dataRequest.manage": "system",
  "reconciliation.read": "system",
  "feedback.read": "system",
  "customerData.export": "user",
  "dataRequest.createOwn": "user",
};

const OPS: ActorName[] = ["REPRESENTATIVE", "ADMIN"];
const ADMIN: ActorName[] = ["ADMIN"];
const NONE: ActorName[] = [];

/** Who is allowed, for a resource of their own and for someone else's. */
const EXPECTED: Record<Action, { own: ActorName[]; other: ActorName[] }> = {
  "booking.read.own": { own: ["CUSTOMER"], other: NONE },
  "booking.read.assigned": { own: ["PRACTITIONER"], other: NONE },
  "booking.read.staff": { own: OPS, other: OPS },
  "booking.statusChange": { own: OPS, other: OPS },
  "booking.assign": { own: OPS, other: OPS },
  "booking.setFee": { own: OPS, other: OPS },
  "booking.recordConsent": { own: OPS, other: OPS },
  "change.apply": { own: OPS, other: OPS },
  "charge.waive": { own: ADMIN, other: ADMIN },
  "customerContact.read": {
    own: ["CUSTOMER", "PRACTITIONER", "REPRESENTATIVE", "ADMIN"],
    other: OPS,
  },
  "visit.start": { own: ["PRACTITIONER"], other: NONE },
  "visit.complete": { own: ["PRACTITIONER"], other: NONE },
  "visit.recordPayment": { own: ["PRACTITIONER"], other: NONE },
  "visitNote.write": { own: ["PRACTITIONER"], other: NONE },
  "visitNote.readOwn": { own: ["PRACTITIONER"], other: NONE },
  "visitNote.readAdmin": { own: ADMIN, other: ADMIN },
  "visit.raiseIssue": { own: ["PRACTITIONER"], other: NONE },
  "practitioner.verify": { own: NONE, other: ADMIN },
  "practitioner.readCredentialDocs": { own: ["PRACTITIONER", "ADMIN"], other: ADMIN },
  "practitioner.manage": { own: ADMIN, other: ADMIN },
  "practitioner.readRecord": { own: ["PRACTITIONER", "ADMIN"], other: ADMIN },
  "practitioner.editProfile": { own: ["PRACTITIONER", "ADMIN"], other: ADMIN },
  "practitioner.editAvailability": {
    own: ["PRACTITIONER", "REPRESENTATIVE", "ADMIN"],
    other: OPS,
  },
  "practitioner.list": { own: OPS, other: OPS },
  "service.manage": { own: ADMIN, other: ADMIN },
  "coverage.manage": { own: ADMIN, other: ADMIN },
  "settings.manage": { own: ADMIN, other: ADMIN },
  "user.invite": { own: ADMIN, other: ADMIN },
  "auditLog.read": { own: ADMIN, other: ADMIN },
  "user.changeRole": { own: NONE, other: ADMIN },
  "user.deactivate": { own: NONE, other: ADMIN },
  "booking.setService": { own: OPS, other: OPS },
  "communication.log": { own: OPS, other: OPS },
  "changeRequest.read": { own: OPS, other: OPS },
  "staffTask.manage": { own: OPS, other: OPS },
  "charge.read": { own: ADMIN, other: ADMIN },
  "concern.manage": { own: ADMIN, other: ADMIN },
  "contactMessage.read": { own: ADMIN, other: ADMIN },
  "dataRequest.manage": { own: ADMIN, other: ADMIN },
  "reconciliation.read": { own: ADMIN, other: ADMIN },
  "feedback.read": { own: ADMIN, other: ADMIN },
  "customerData.export": { own: ["CUSTOMER"], other: NONE },
  "dataRequest.createOwn": { own: ["CUSTOMER"], other: NONE },
};

const cases = ACTIONS.flatMap((action) =>
  ACTOR_NAMES.flatMap((actorName) =>
    (["own", "other"] as const).map((ownership) => ({
      action,
      actorName,
      ownership,
      allowed: EXPECTED[action][ownership].includes(actorName),
    })),
  ),
);

describe("authorization matrix", () => {
  it("covers every action the brief lists", () => {
    const required = [
      "booking.read.own",
      "booking.read.staff",
      "booking.statusChange",
      "booking.assign",
      "booking.setFee",
      "booking.recordConsent",
      "change.apply",
      "charge.waive",
      "practitioner.verify",
      "practitioner.readCredentialDocs",
      "service.manage",
      "coverage.manage",
      "settings.manage",
      "user.invite",
      "user.changeRole",
      "user.deactivate",
      "auditLog.read",
      "customerContact.read",
      "visit.start",
      "visit.complete",
      "visit.recordPayment",
      "visitNote.write",
    ];
    for (const a of required) expect(ACTIONS).toContain(a);
    expect(Object.keys(EXPECTED).sort()).toEqual([...ACTIONS].sort());
    expect(cases).toHaveLength(ACTIONS.length * ACTOR_NAMES.length * 2);
  });

  it.each(cases)(
    "$actorName $action on $ownership resource -> allowed=$allowed",
    ({ action, actorName, ownership, allowed }) => {
      expect(can(actorFor(actorName), action, resourceFor(action, ownership))).toBe(allowed);
    },
  );
});

describe("policy details", () => {
  const rep: Actor = { kind: "user", userId: ME, role: "REPRESENTATIVE", mfa: true };
  const practitioner: Actor = { kind: "user", userId: ME, role: "PRACTITIONER", mfa: false };

  it("denies ADMIN and REPRESENTATIVE everything without two-factor", () => {
    for (const role of ["ADMIN", "REPRESENTATIVE"] as const) {
      const actor: Actor = { kind: "user", userId: ME, role, mfa: false };
      for (const action of ACTIONS) {
        expect(can(actor, action, resourceFor(action, "other"))).toBe(false);
        expect(can(actor, action, resourceFor(action, "own"))).toBe(false);
      }
    }
  });

  it("REPRESENTATIVE cannot invite staff or waive charges", () => {
    expect(can(rep, "user.invite", { type: "system" })).toBe(false);
    expect(can(rep, "charge.waive", resourceFor("charge.waive", "other"))).toBe(false);
  });

  it("practitioners see contact details only inside the visibility window", () => {
    const booking = resourceFor("customerContact.read", "own");
    expect(
      can(practitioner, "customerContact.read", { ...booking, practitionerAccess: "FULL" }),
    ).toBe(true);
    expect(
      can(practitioner, "customerContact.read", { ...booking, practitionerAccess: "SUMMARY" }),
    ).toBe(false);
    expect(
      can(practitioner, "customerContact.read", { ...booking, practitionerAccess: undefined }),
    ).toBe(false);
  });

  it("visit notes need VISIT_NOTES_ENABLED", () => {
    const booking = resourceFor("visitNote.write", "own");
    expect(can(practitioner, "visitNote.write", { ...booking, visitNotesEnabled: false })).toBe(
      false,
    );
    const admin: Actor = { kind: "user", userId: ME, role: "ADMIN", mfa: true };
    for (const action of ["visitNote.readOwn", "visitNote.readAdmin"] as const) {
      expect(can(practitioner, action, { ...booking, visitNotesEnabled: false })).toBe(false);
      expect(can(admin, action, { ...booking, visitNotesEnabled: false })).toBe(false);
    }
  });

  it("a guest booking (no customer) is nobody's own", () => {
    const customer: Actor = { kind: "user", userId: ME, role: "CUSTOMER", mfa: false };
    expect(
      can(customer, "booking.read.own", {
        type: "booking",
        customerUserId: null,
        assignedPractitionerUserId: null,
      }),
    ).toBe(false);
  });

  it("denies unknown actions and missing resources", () => {
    const admin: Actor = { kind: "user", userId: ME, role: "ADMIN", mfa: true };
    expect(can(admin, "user.delete" as Action, { type: "system" } as never)).toBe(false);
    expect(can(admin, "toString" as Action, { type: "system" } as never)).toBe(false);
    expect(can(admin, "user.invite", null as never)).toBe(false);
  });

  it("authorize throws Forbidden; authorizeOr404 throws NotFound", () => {
    expect(() => authorize(GUEST, "auditLog.read", { type: "system" })).toThrow(/access/);
    expect(() => authorizeOr404(GUEST, "auditLog.read", { type: "system" })).toThrow("Not found.");
  });
});
