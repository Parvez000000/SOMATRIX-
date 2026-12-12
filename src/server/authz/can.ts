/**
 * The central authorization policy (CLAUDE.md security rules 1 and 4). Every
 * service and repository asks `can(actor, action, resource)` before acting.
 * Deny by default: an action that is not listed here, or an actor or resource
 * that does not match a rule, is denied.
 *
 * `can` is pure. Callers load the facts the rule needs (who the booking
 * belongs to, who is assigned, the practitioner's visibility) and pass them in
 * the resource, so the rules can be tested as a table (src/server/authz/can.test.ts).
 */
import type { Role } from "@/generated/prisma/enums";
import { MFA_REQUIRED_ROLES } from "@/server/auth/policy";
import { NotFoundError } from "@/server/errors";

import { type Actor, ForbiddenError, type UserActor } from "./actor";
import type { PractitionerAccess } from "./visibility";

/** A booking, described by the facts the policy needs. */
export interface BookingResource {
  type: "booking";
  /** The customer account the booking belongs to (null for guest bookings). */
  customerUserId: string | null;
  /** The User id of the assigned practitioner, if any. */
  assignedPractitionerUserId: string | null;
  /** For practitioners: what the visibility window allows now. Default NONE. */
  practitionerAccess?: PractitionerAccess;
  /** VISIT_NOTES_ENABLED. Default false. */
  visitNotesEnabled?: boolean;
}

/** Another (or the same) user account. */
export interface UserResource {
  type: "user";
  userId: string;
}

/** A practitioner, by their User id. */
export interface PractitionerResource {
  type: "practitioner";
  userId: string;
}

/** Site-wide things with no owner (services, coverage, settings, audit log, invitations). */
export interface SystemResource {
  type: "system";
}

export const SYSTEM: SystemResource = Object.freeze({ type: "system" });

/** Every action and the kind of resource it applies to. */
export interface ActionResources {
  "booking.read.own": BookingResource;
  "booking.read.assigned": BookingResource;
  "booking.read.staff": BookingResource;
  "booking.statusChange": BookingResource;
  "booking.assign": BookingResource;
  "booking.setFee": BookingResource;
  "booking.recordConsent": BookingResource;
  "change.apply": BookingResource;
  "charge.waive": BookingResource;
  "customerContact.read": BookingResource;
  "visit.start": BookingResource;
  "visit.complete": BookingResource;
  "visit.recordPayment": BookingResource;
  "visitNote.write": BookingResource;
  "visitNote.readOwn": BookingResource;
  "visitNote.readAdmin": BookingResource;
  "visit.raiseIssue": BookingResource;
  "practitioner.verify": PractitionerResource;
  "practitioner.readCredentialDocs": PractitionerResource;
  "practitioner.manage": PractitionerResource;
  "practitioner.readRecord": PractitionerResource;
  "practitioner.editProfile": PractitionerResource;
  "practitioner.editAvailability": PractitionerResource;
  "practitioner.list": SystemResource;
  "service.manage": SystemResource;
  "coverage.manage": SystemResource;
  "settings.manage": SystemResource;
  "user.invite": SystemResource;
  "auditLog.read": SystemResource;
  "user.changeRole": UserResource;
  "user.deactivate": UserResource;
  "booking.setService": BookingResource;
  "communication.log": BookingResource;
  "changeRequest.read": SystemResource;
  "staffTask.manage": SystemResource;
  "charge.read": SystemResource;
  "concern.manage": SystemResource;
  "contactMessage.read": SystemResource;
  "dataRequest.manage": SystemResource;
  "reconciliation.read": SystemResource;
  "feedback.read": SystemResource;
  "customerData.export": UserResource;
  "dataRequest.createOwn": UserResource;
}

export type Action = keyof ActionResources;

export const ACTIONS = [
  "booking.read.own",
  "booking.read.assigned",
  "booking.read.staff",
  "booking.statusChange",
  "booking.assign",
  "booking.setFee",
  "booking.recordConsent",
  "change.apply",
  "charge.waive",
  "customerContact.read",
  "visit.start",
  "visit.complete",
  "visit.recordPayment",
  "visitNote.write",
  "visitNote.readOwn",
  "visitNote.readAdmin",
  "visit.raiseIssue",
  "practitioner.verify",
  "practitioner.readCredentialDocs",
  "practitioner.manage",
  "practitioner.readRecord",
  "practitioner.editProfile",
  "practitioner.editAvailability",
  "practitioner.list",
  "service.manage",
  "coverage.manage",
  "settings.manage",
  "user.invite",
  "auditLog.read",
  "user.changeRole",
  "user.deactivate",
  "booking.setService",
  "communication.log",
  "changeRequest.read",
  "staffTask.manage",
  "charge.read",
  "concern.manage",
  "contactMessage.read",
  "dataRequest.manage",
  "reconciliation.read",
  "feedback.read",
  "customerData.export",
  "dataRequest.createOwn",
] as const satisfies readonly Action[];

const OPS: readonly Role[] = ["REPRESENTATIVE", "ADMIN"];

type Rule<A extends Action> = (actor: UserActor, resource: ActionResources[A]) => boolean;

const is =
  (...roles: Role[]) =>
  (actor: UserActor) =>
    roles.includes(actor.role);
const ops = (actor: UserActor) => OPS.includes(actor.role);
const adminOnly = is("ADMIN");

const isSelfPractitioner = (actor: UserActor, p: PractitionerResource) =>
  actor.role === "PRACTITIONER" && p.userId === actor.userId;

const isAssignedPractitioner = (actor: UserActor, b: BookingResource) =>
  actor.role === "PRACTITIONER" &&
  b.assignedPractitionerUserId !== null &&
  b.assignedPractitionerUserId === actor.userId;

const RULES: { [A in Action]: Rule<A> } = {
  "booking.read.own": (a, b) =>
    a.role === "CUSTOMER" && b.customerUserId !== null && b.customerUserId === a.userId,
  "booking.read.assigned": isAssignedPractitioner,
  "booking.read.staff": ops,
  "booking.statusChange": ops,
  "booking.assign": ops,
  "booking.setFee": ops,
  "booking.recordConsent": ops,
  "change.apply": ops,
  // REPRESENTATIVE cannot waive charges.
  "charge.waive": adminOnly,
  "customerContact.read": (a, b) =>
    ops(a) ||
    (a.role === "CUSTOMER" && b.customerUserId !== null && b.customerUserId === a.userId) ||
    (isAssignedPractitioner(a, b) && b.practitionerAccess === "FULL"),
  "visit.start": isAssignedPractitioner,
  "visit.complete": isAssignedPractitioner,
  "visit.recordPayment": isAssignedPractitioner,
  "visitNote.write": (a, b) => isAssignedPractitioner(a, b) && b.visitNotesEnabled === true,
  // Part 8: the author reads their own notes (the repository filters by author); an ADMIN reads
  // all of them, audit-logged. Nobody does when VISIT_NOTES_ENABLED is off.
  "visitNote.readOwn": (a, b) => isAssignedPractitioner(a, b) && b.visitNotesEnabled === true,
  "visitNote.readAdmin": (a, b) => a.role === "ADMIN" && b.visitNotesEnabled === true,
  // Part 8: "Raise an issue" on a visit creates a StaffTask; it never changes the status.
  "visit.raiseIssue": isAssignedPractitioner,
  // Nobody verifies their own practitioner record.
  "practitioner.verify": (a, p) => a.role === "ADMIN" && p.userId !== a.userId,
  "practitioner.readCredentialDocs": (a, p) => a.role === "ADMIN" || isSelfPractitioner(a, p),
  // Profile, credentials, approvals, service area and status: ADMIN only.
  "practitioner.manage": adminOnly,
  // A practitioner sees their own record only, never another practitioner's.
  "practitioner.readRecord": (a, p) => a.role === "ADMIN" || isSelfPractitioner(a, p),
  // Bio and photo. The display name is shown to customers as verified, so it stays ADMIN-only.
  "practitioner.editProfile": (a, p) => a.role === "ADMIN" || isSelfPractitioner(a, p),
  // Availability: the practitioner themselves, representatives and admins (audit-logged).
  "practitioner.editAvailability": (a, p) => ops(a) || isSelfPractitioner(a, p),
  // Names, status, services, areas and availability, for operations work.
  "practitioner.list": ops,
  "service.manage": adminOnly,
  "coverage.manage": adminOnly,
  "settings.manage": adminOnly,
  // REPRESENTATIVE cannot invite staff.
  "user.invite": adminOnly,
  "auditLog.read": adminOnly,
  // An ADMIN cannot change their own role or deactivate themselves; another ADMIN must.
  "user.changeRole": (a, u) => a.role === "ADMIN" && u.userId !== a.userId,
  "user.deactivate": (a, u) => a.role === "ADMIN" && u.userId !== a.userId,
  // Part 7 operations panel.
  "booking.setService": ops,
  "communication.log": ops,
  "changeRequest.read": ops,
  // Practitioner issues inbox.
  "staffTask.manage": ops,
  // Pending charges, reconciliation, concerns, contact messages and data requests: ADMIN only.
  "charge.read": adminOnly,
  "concern.manage": adminOnly,
  "contactMessage.read": adminOnly,
  "dataRequest.manage": adminOnly,
  "reconciliation.read": adminOnly,
  // Part 9: feedback is seen by ADMIN only in v1 (never published on the site).
  "feedback.read": adminOnly,
  // Part 9: a customer exports, or sends privacy requests about, their own account only.
  "customerData.export": (a, u) => a.role === "CUSTOMER" && u.userId === a.userId,
  "dataRequest.createOwn": (a, u) => a.role === "CUSTOMER" && u.userId === a.userId,
};

/** True when the actor may perform the action on the resource. Deny by default. */
export function can<A extends Action>(
  actor: Actor,
  action: A,
  resource: ActionResources[A],
): boolean {
  if (actor.kind !== "user") return false; // guests have no policy actions
  if (MFA_REQUIRED_ROLES.includes(actor.role) && actor.mfa !== true) return false;
  const rule = Object.prototype.hasOwnProperty.call(RULES, action)
    ? (RULES[action] as Rule<A>)
    : undefined;
  if (!rule || !resource || typeof resource !== "object") return false;
  return rule(actor, resource) === true;
}

/** Throws ForbiddenError unless allowed. Use for actions on things the actor already knows exist. */
export function authorize<A extends Action>(
  actor: Actor,
  action: A,
  resource: ActionResources[A],
): asserts actor is UserActor {
  if (!can(actor, action, resource)) throw new ForbiddenError();
}

/**
 * Throws NotFoundError unless allowed. Use when the actor may not even know
 * the object exists (CLAUDE.md: return 404, not 403).
 */
export function authorizeOr404<A extends Action>(
  actor: Actor,
  action: A,
  resource: ActionResources[A],
): asserts actor is UserActor {
  if (!can(actor, action, resource)) throw new NotFoundError();
}
