import { describe, expect, it } from "vitest";

import type { Role } from "@/generated/prisma/enums";

import { accountLinkFor, gateDecision, safeNextPath } from "./gate";

const active = (role: Role) => ({ role, stage: "ACTIVE" as const });

describe("proxy gate", () => {
  it.each(["/admin", "/admin/users", "/ADMIN/users", "/ops", "/ops/bookings/x"])(
    "hides %s from customers, practitioners and guests",
    (path) => {
      expect(gateDecision(path, active("CUSTOMER")).kind).toBe("notFound");
      expect(gateDecision(path, active("PRACTITIONER")).kind).toBe("notFound");
      expect(gateDecision(path, null).kind).toBe("notFound");
      expect(gateDecision(path, active("ADMIN")).kind).toBe("allow");
    },
  );

  it("lets representatives into /ops but hides /admin from them (Part 7)", () => {
    for (const path of ["/ops", "/ops/requests/x", "/ops/changes"]) {
      expect(gateDecision(path, active("REPRESENTATIVE")).kind).toBe("allow");
    }
    for (const path of [
      "/admin",
      "/admin/settings",
      "/Admin/users",
      "/admin/reconciliation/export",
    ]) {
      expect(gateDecision(path, active("REPRESENTATIVE")).kind).toBe("notFound");
    }
  });

  it("sends staff who have not finished 2FA to the 2FA pages", () => {
    expect(gateDecision("/admin", { role: "ADMIN", stage: "MFA_ENROLMENT" })).toEqual({
      kind: "redirect",
      to: "/login/setup-2fa",
    });
    expect(gateDecision("/ops", { role: "REPRESENTATIVE", stage: "MFA_CHALLENGE" })).toEqual({
      kind: "redirect",
      to: "/login/2fa",
    });
  });

  it("keeps /practitioner for practitioners and /account for customers", () => {
    expect(gateDecision("/practitioner", active("PRACTITIONER")).kind).toBe("allow");
    expect(gateDecision("/practitioner", active("CUSTOMER")).kind).toBe("notFound");
    expect(gateDecision("/practitioner", active("ADMIN")).kind).toBe("notFound");
    expect(gateDecision("/account", active("CUSTOMER")).kind).toBe("allow");
    expect(gateDecision("/account", active("PRACTITIONER")).kind).toBe("notFound");
    expect(gateDecision("/account", null)).toEqual({
      kind: "redirect",
      to: "/login?next=%2Faccount",
    });
  });

  it("does not gate public pages or look-alike prefixes", () => {
    expect(gateDecision("/", null).kind).toBe("allow");
    expect(gateDecision("/administrator-info", null).kind).toBe("allow");
    expect(gateDecision("/opsy", null).kind).toBe("allow");
  });
});

describe("safe redirect after login", () => {
  it("follows only same-site paths the role may open", () => {
    expect(safeNextPath("/account", "CUSTOMER")).toBe("/account");
    expect(safeNextPath("/admin/users", "CUSTOMER")).toBe("/account");
    expect(safeNextPath("//evil.example", "CUSTOMER")).toBe("/account");
    expect(safeNextPath("/\\evil.example", "ADMIN")).toBe("/admin");
    expect(safeNextPath("https://evil.example", "ADMIN")).toBe("/admin");
    expect(safeNextPath(undefined, "REPRESENTATIVE")).toBe("/ops");
    expect(safeNextPath("/admin/users", "ADMIN")).toBe("/admin/users");
  });
});

describe("header account link", () => {
  it("offers sign in to visitors and to sessions still waiting for 2FA", () => {
    expect(accountLinkFor(null)).toEqual({ href: "/login", label: "Sign in" });
    expect(accountLinkFor({ role: "ADMIN", stage: "MFA_CHALLENGE" })).toEqual({
      href: "/login",
      label: "Sign in",
    });
    expect(accountLinkFor({ role: "PRACTITIONER", stage: "MFA_ENROLMENT" }).href).toBe("/login");
  });

  it("sends signed-in users to their own area", () => {
    expect(accountLinkFor(active("CUSTOMER"))).toEqual({ href: "/account", label: "Your account" });
    expect(accountLinkFor(active("PRACTITIONER"))).toEqual({
      href: "/practitioner",
      label: "Staff area",
    });
    expect(accountLinkFor(active("REPRESENTATIVE")).href).toBe("/ops");
    expect(accountLinkFor(active("ADMIN")).href).toBe("/admin");
  });
});
