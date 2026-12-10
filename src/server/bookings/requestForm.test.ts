import { describe, expect, it } from "vitest";

import { cleanFormValues, parseNeed, toBookingRequestInput, toStep3Input } from "./requestForm";

const ID = "11111111-1111-4111-8111-111111111111";

describe("booking form mapping", () => {
  it("reads the 'what you need' choice", () => {
    expect(parseNeed(`service:${ID}`)).toEqual({ serviceId: ID });
    expect(parseNeed(`concern:${ID}`)).toEqual({ concernId: ID });
    expect(parseNeed("not_sure")).toEqual({});
    expect(parseNeed(undefined)).toBe("missing");
    expect(parseNeed("service:../../etc")).toBe("invalid");
    expect(parseNeed(`practitioner:${ID}`)).toBe("invalid");
  });

  it("turns ticked boxes into booleans and drops fields that do not apply", () => {
    const step3 = toStep3Input({
      bookingFor: "SELF",
      patientName: "Someone",
      patientAgeBand: "AGE_60_PLUS",
      guardianDeclaration: "on",
      contactConsent: "on",
    });
    expect(step3).toMatchObject({
      bookingFor: "SELF",
      contactConsent: true,
      emergencyAcknowledged: false,
      guardianDeclaration: false,
    });
    expect(step3).not.toHaveProperty("patientName");
  });

  it("builds the whole request", () => {
    expect(
      toBookingRequestInput({ need: `service:${ID}`, pinCode: "110001", timeFlexible: "on" }),
    ).toMatchObject({ serviceId: ID, pinCode: "110001", timeFlexible: true });
    expect(toBookingRequestInput({ pinCode: "110001" })).toBeNull();
  });

  it("keeps only known fields, cut to a safe length", () => {
    const v = cleanFormValues({ role: "ADMIN", contactName: "x".repeat(1000) });
    expect(v).not.toHaveProperty("role");
    expect(v.contactName).toHaveLength(600);
  });
});
