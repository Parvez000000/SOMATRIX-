import { describe, expect, it } from "vitest";

import {
  canRequestChange,
  chargeForChangeRequest,
  chargeForCustomerChange,
  type ChargeSettings,
} from "./charges";

const S: ChargeSettings = {
  cancellationChargePaise: 10000,
  rescheduleChargePaise: 5000,
  chargeFromStatus: "CONFIRMED",
};

describe("customer change charges", () => {
  it("charges nothing before the booking is confirmed", () => {
    for (const status of [
      "REQUEST_RECEIVED",
      "AWAITING_CUSTOMER_CALL",
      "AVAILABILITY_CHECKED",
      "PRACTITIONER_ASSIGNED",
      "RESCHEDULED",
    ] as const) {
      expect(chargeForCustomerChange("CANCEL", status, S)).toBe(0);
      expect(chargeForCustomerChange("RESCHEDULE", status, S)).toBe(0);
    }
  });

  it("uses the settings amounts once confirmed", () => {
    expect(chargeForCustomerChange("CANCEL", "CONFIRMED", S)).toBe(10000);
    expect(chargeForCustomerChange("RESCHEDULE", "CONFIRMED", S)).toBe(5000);
    expect(
      chargeForCustomerChange("CANCEL", "CONFIRMED", { ...S, cancellationChargePaise: 0 }),
    ).toBe(0);
  });

  it("follows the chargeFromStatus setting", () => {
    const later = { ...S, chargeFromStatus: "VISIT_IN_PROGRESS" as const };
    expect(chargeForCustomerChange("CANCEL", "CONFIRMED", later)).toBe(0);
  });

  it("allows changes only before the visit starts", () => {
    expect(canRequestChange("CONFIRMED")).toBe(true);
    expect(canRequestChange("VISIT_IN_PROGRESS")).toBe(false);
    expect(canRequestChange("COMPLETED")).toBe(false);
    expect(canRequestChange("CANCELLED")).toBe(false);
    expect(chargeForCustomerChange("CANCEL", "COMPLETED", S)).toBe(0);
  });
});

describe("charges when a change request is applied (Part 7)", () => {
  it("charges only customer requests made at or after the setting's status", () => {
    const cr = (over: Partial<Parameters<typeof chargeForChangeRequest>[0]> = {}) => ({
      type: "CANCEL" as const,
      initiatedBy: "CUSTOMER" as const,
      statusAtRequest: "CONFIRMED" as const,
      ...over,
    });
    expect(chargeForChangeRequest(cr(), S)).toBe(10000);
    expect(chargeForChangeRequest(cr({ type: "RESCHEDULE" }), S)).toBe(5000);
    expect(chargeForChangeRequest(cr({ statusAtRequest: "PRACTITIONER_ASSIGNED" }), S)).toBe(0);
    expect(chargeForChangeRequest(cr({ initiatedBy: "SOMATRIX" }), S)).toBe(0);
    expect(chargeForChangeRequest(cr(), { ...S, chargeFromStatus: "VISIT_IN_PROGRESS" })).toBe(0);
  });
});
