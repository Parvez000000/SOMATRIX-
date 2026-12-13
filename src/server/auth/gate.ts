/**
 * The coarse first gate used by src/proxy.ts. Pure, so it is unit tested.
 * It is never the only check: every page, server action and route handler
 * enforces the policy again (src/server/authz/can.ts).
 */
import { isSafeInternalPath } from "@/lib/security/safeUrl";
import type { Role } from "@/generated/prisma/enums";

import type { SessionStage } from "./policy";

/** Set by src/proxy.ts on every request; any client-sent value is replaced. */
export const REQUEST_ID_HEADER = "x-request-id";

export interface GateRule {
  prefix: string;
  roles: readonly Role[];
  /** Hidden areas answer 404 to everyone else, so their existence is not revealed. */
  hidden: boolean;
}

const GATE_RULES: readonly GateRule[] = [
  { prefix: "/admin", roles: ["ADMIN"], hidden: true },
  { prefix: "/ops", roles: ["ADMIN", "REPRESENTATIVE"], hidden: true },
  { prefix: "/practitioner", roles: ["PRACTITIONER"], hidden: false },
  { prefix: "/account", roles: ["CUSTOMER"], hidden: false },
  // Part 11: signed-in pages for every role are gated here too, so they answer
  // with a real redirect before any rendering.
  {
    prefix: "/security",
    roles: ["ADMIN", "REPRESENTATIVE", "PRACTITIONER", "CUSTOMER"],
    hidden: false,
  },
  {
    prefix: "/login/continue",
    roles: ["ADMIN", "REPRESENTATIVE", "PRACTITIONER", "CUSTOMER"],
    hidden: false,
  },
];

export function gateRuleFor(pathname: string): GateRule | null {
  const path = pathname.toLowerCase();
  return GATE_RULES.find((r) => path === r.prefix || path.startsWith(`${r.prefix}/`)) ?? null;
}

export type GateDecision =
  { kind: "allow" } | { kind: "notFound" } | { kind: "redirect"; to: string };

export function gateDecision(
  pathname: string,
  session: { role: Role; stage: SessionStage } | null,
): GateDecision {
  const rule = gateRuleFor(pathname);
  if (!rule) return { kind: "allow" };
  if (!session) {
    return rule.hidden
      ? { kind: "notFound" }
      : { kind: "redirect", to: `/login?next=${encodeURIComponent(pathname)}` };
  }
  if (!rule.roles.includes(session.role)) return { kind: "notFound" };
  if (session.stage === "MFA_CHALLENGE") return { kind: "redirect", to: "/login/2fa" };
  if (session.stage === "MFA_ENROLMENT") return { kind: "redirect", to: "/login/setup-2fa" };
  return { kind: "allow" };
}

/** Where each role lands after signing in. */
/**
 * The account link in the public site header: "Sign in" unless fully signed
 * in (a session still waiting for 2FA counts as signed out here).
 */
export function accountLinkFor(session: { role: Role; stage: SessionStage } | null): {
  href: string;
  label: string;
} {
  if (!session || session.stage !== "ACTIVE") return { href: "/login", label: "Sign in" };
  if (session.role === "CUSTOMER") return { href: "/account", label: "Your account" };
  return { href: homePathFor(session.role), label: "Staff area" };
}

export function homePathFor(role: Role): string {
  switch (role) {
    case "ADMIN":
      return "/admin";
    case "REPRESENTATIVE":
      return "/ops";
    case "PRACTITIONER":
      return "/practitioner";
    default:
      return "/account";
  }
}

/** Only same-site relative paths are followed after login (no open redirects). */
export function safeNextPath(next: unknown, role: Role): string {
  // A plain internal path only: no query string, no "//host", no scheme (Part 10).
  if (!isSafeInternalPath(next) || next.includes("?") || !/^\/[\w\-/]*$/.test(next)) {
    return homePathFor(role);
  }
  const decision = gateDecision(next, { role, stage: "ACTIVE" });
  return decision.kind === "allow" ? next : homePathFor(role);
}
