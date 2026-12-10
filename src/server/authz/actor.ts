/**
 * Who is making a request. Every repository function takes an Actor and
 * scopes its queries by it. The Actor is built server-side from the session
 * (src/server/auth/session.ts), never from client input.
 */
import type { ActorRole, Role } from "@/generated/prisma/enums";

export type Actor =
  | { kind: "guest" }
  | {
      kind: "user";
      userId: string;
      role: Role;
      /**
       * True when this session passed two-factor authentication. Staff roles
       * that require 2FA are denied every action by `can()` without it.
       */
      mfa: boolean;
    };

export type UserActor = Extract<Actor, { kind: "user" }>;

export const GUEST: Actor = Object.freeze({ kind: "guest" });

export const STAFF_ROLES = ["PRACTITIONER", "REPRESENTATIVE", "ADMIN"] as const;
export const OPERATIONS_ROLES = ["REPRESENTATIVE", "ADMIN"] as const;

export class ForbiddenError extends Error {
  readonly code = "FORBIDDEN";
  constructor() {
    super("You do not have access to this.");
    this.name = "ForbiddenError";
  }
}

export function hasRole(
  actor: Actor,
  roles: readonly Role[],
): actor is Extract<Actor, { kind: "user" }> {
  return actor.kind === "user" && roles.includes(actor.role);
}

/** Throws ForbiddenError unless the actor is a user with one of the roles. */
export function requireRole(
  actor: Actor,
  roles: readonly Role[],
): asserts actor is Extract<Actor, { kind: "user" }> {
  if (!hasRole(actor, roles)) throw new ForbiddenError();
}

export function actorRoleOf(actor: Actor): ActorRole {
  return actor.kind === "guest" ? "GUEST" : actor.role;
}

export function actorUserIdOf(actor: Actor): string | null {
  return actor.kind === "guest" ? null : actor.userId;
}
