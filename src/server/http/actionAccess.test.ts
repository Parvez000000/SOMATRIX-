import { describe, expect, it } from "vitest";

import { actionDecision, isActionId } from "./actionAccess";

const active = (role: "ADMIN" | "REPRESENTATIVE" | "PRACTITIONER" | "CUSTOMER") =>
  ({ role, stage: "ACTIVE" }) as const;

describe("actionDecision", () => {
  it("refuses unknown actions (default deny)", () => {
    expect(actionDecision(null, active("ADMIN"))).toBe("notFound");
    expect(actionDecision("someNewAction", active("ADMIN"))).toBe("notFound");
    expect(actionDecision("toString", active("ADMIN"))).toBe("notFound");
  });

  it("role actions: 401 without a full session, 404 for the wrong role", () => {
    expect(actionDecision("saveServiceAction", null)).toBe("unauthenticated");
    expect(actionDecision("saveServiceAction", { role: "ADMIN", stage: "MFA_CHALLENGE" })).toBe(
      "unauthenticated",
    );
    expect(actionDecision("saveServiceAction", active("REPRESENTATIVE"))).toBe("notFound");
    expect(actionDecision("saveServiceAction", active("ADMIN"))).toBe("allow");
    expect(actionDecision("revealVisitNotesAction", active("REPRESENTATIVE"))).toBe("notFound");
    expect(actionDecision("workflowAction", active("REPRESENTATIVE"))).toBe("allow");
    expect(actionDecision("customerChangeAction", active("PRACTITIONER"))).toBe("notFound");
  });

  it("public and session actions", () => {
    expect(actionDecision("bookingStepAction", null)).toBe("allow");
    expect(actionDecision("mfaChallengeAction", null)).toBe("unauthenticated");
    expect(actionDecision("mfaChallengeAction", { role: "ADMIN", stage: "MFA_CHALLENGE" })).toBe(
      "allow",
    );
    expect(actionDecision("changePasswordAction", { role: "ADMIN", stage: "MFA_ENROLMENT" })).toBe(
      "unauthenticated",
    );
  });

  it("accepts only hex action ids", () => {
    expect(isActionId("60c012b4ccd4ac0adbfb7ed5d2a9cdb8cfef96378f")).toBe(true);
    expect(isActionId("../../etc")).toBe(false);
    expect(isActionId(null)).toBe(false);
  });
});
