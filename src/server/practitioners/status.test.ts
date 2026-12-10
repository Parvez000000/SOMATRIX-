import { describe, expect, it } from "vitest";

import {
  allowedPractitionerTransitions,
  canTransitionPractitioner,
  expiryState,
  verificationBlockers,
} from "./status";

describe("practitioner status flow", () => {
  it("follows APPLIED -> UNDER_REVIEW -> VERIFIED -> SUSPENDED -> UNDER_REVIEW only", () => {
    expect(canTransitionPractitioner("APPLIED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionPractitioner("UNDER_REVIEW", "VERIFIED")).toBe(true);
    expect(canTransitionPractitioner("VERIFIED", "SUSPENDED")).toBe(true);
    expect(canTransitionPractitioner("SUSPENDED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionPractitioner("APPLIED", "VERIFIED")).toBe(false);
    expect(canTransitionPractitioner("SUSPENDED", "VERIFIED")).toBe(false);
    expect(canTransitionPractitioner("VERIFIED", "APPLIED")).toBe(false);
    expect(allowedPractitionerTransitions("VERIFIED")).toEqual(["SUSPENDED"]);
  });

  it("needs verified identity, a verified qualification and in-date required credentials", () => {
    const now = new Date();
    const qual = {
      type: "QUALIFICATION" as const,
      isRequired: true,
      verifiedAt: now,
      expiresAt: null,
    };
    expect(
      verificationBlockers({ identityVerifiedAt: now, credentials: [qual], today: "2026-12-10" }),
    ).toEqual([]);
    expect(
      verificationBlockers({ identityVerifiedAt: null, credentials: [], today: "2026-12-10" }),
    ).toEqual(["IDENTITY_NOT_VERIFIED", "NO_VERIFIED_QUALIFICATION"]);
    expect(
      verificationBlockers({
        identityVerifiedAt: now,
        today: "2026-12-10",
        credentials: [
          qual,
          { type: "REGISTRATION", isRequired: true, verifiedAt: now, expiresAt: "2026-12-09" },
          { type: "TRAINING", isRequired: true, verifiedAt: null, expiresAt: null },
        ],
      }),
    ).toEqual(["REQUIRED_CREDENTIAL_NOT_VERIFIED", "REQUIRED_CREDENTIAL_EXPIRED"]);
  });

  it("classifies expiry dates", () => {
    expect(expiryState(null, "2026-12-10", "2027-01-09")).toBe("NO_EXPIRY");
    expect(expiryState("2026-12-09", "2026-12-10", "2027-01-09")).toBe("EXPIRED");
    expect(expiryState("2026-12-10", "2026-12-10", "2027-01-09")).toBe("EXPIRING_SOON");
    expect(expiryState("2027-01-09", "2026-12-10", "2027-01-09")).toBe("EXPIRING_SOON");
    expect(expiryState("2027-01-10", "2026-12-10", "2027-01-09")).toBe("VALID");
  });
});
