import { describe, expect, it } from "vitest";

import { addDays, istDateString } from "@/lib/utils/time";

import {
  bookingRequestSchema,
  changeRequestSchema,
  preferredDateRange,
  step2Schema,
  step3Schema,
} from "./requestSchema";

const NOW = new Date("2026-12-10T08:00:00Z");
const today = istDateString(NOW);
const SERVICE = "11111111-1111-4111-8111-111111111111";

function valid(overrides: Record<string, unknown> = {}) {
  return {
    serviceId: SERVICE,
    addressLine: "House 1",
    locality: "Test",
    pinCode: "110001",
    preferredDate: addDays(today, 2),
    preferredTimeSlot: "MORNING",
    contactName: "Asha",
    contactMobile: "9876543210",
    bookingFor: "SELF",
    patientAgeBand: "AGE_18_59",
    contactConsent: true,
    emergencyAcknowledged: true,
    ...overrides,
  };
}

function errorsOf(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.success ? [] : result.error!.issues.map((i) => i.path.join("."));
}

describe("booking request schema", () => {
  const schema = bookingRequestSchema(NOW);

  it("accepts a complete request and normalises the mobile number", () => {
    const r = schema.parse(valid());
    expect(r.contactMobile).toBe("+919876543210");
    expect(r.practitionerShareConsent).toBe(false);
    expect(r.guardianDeclaration).toBe(false);
  });

  it("rejects unknown keys such as a client-sent status, price, user id or consent time", () => {
    for (const extra of [
      { status: "CONFIRMED" },
      { quotedFeePaise: 1 },
      { userId: SERVICE },
      { practitionerShareConsentAt: "2026-01-01" },
    ]) {
      expect(schema.safeParse(valid(extra)).success).toBe(false);
    }
  });

  it("requires both acknowledgements", () => {
    expect(errorsOf(schema.safeParse(valid({ contactConsent: false })))).toContain(
      "contactConsent",
    );
    expect(errorsOf(schema.safeParse(valid({ emergencyAcknowledged: undefined })))).toContain(
      "emergencyAcknowledged",
    );
  });

  it("requires the guardian declaration for someone under 18", () => {
    expect(errorsOf(schema.safeParse(valid({ patientAgeBand: "UNDER_18" })))).toEqual([
      "guardianDeclaration",
    ]);
    expect(
      schema.safeParse(valid({ patientAgeBand: "UNDER_18", guardianDeclaration: true })).success,
    ).toBe(true);
    const step3 = {
      contactName: "Asha",
      contactMobile: "9876543210",
      bookingFor: "SELF",
      patientAgeBand: "UNDER_18",
      contactConsent: true,
      emergencyAcknowledged: true,
    };
    expect(errorsOf(step3Schema.safeParse(step3))).toEqual(["guardianDeclaration"]);
    expect(step3Schema.safeParse({ ...step3, guardianDeclaration: true }).success).toBe(true);
  });

  it("requires the other person's name when the visit is for someone else", () => {
    expect(errorsOf(schema.safeParse(valid({ bookingFor: "SOMEONE_ELSE" })))).toEqual([
      "patientName",
    ]);
  });

  it("needs a service, a concern or a short description", () => {
    expect(errorsOf(schema.safeParse(valid({ serviceId: undefined })))).toEqual(["concernText"]);
    expect(
      schema.safeParse(valid({ serviceId: undefined, concernText: "Back pain" })).success,
    ).toBe(true);
    expect(schema.safeParse(valid({ serviceId: undefined, concernId: SERVICE })).success).toBe(
      true,
    );
    expect(schema.safeParse(valid({ concernId: SERVICE })).success).toBe(false);
  });

  it("limits the free text", () => {
    expect(errorsOf(schema.safeParse(valid({ concernText: "a".repeat(501) })))).toEqual([
      "concernText",
    ]);
    expect(errorsOf(schema.safeParse(valid({ existingCondition: "a".repeat(301) })))).toEqual([
      "existingCondition",
    ]);
    expect(errorsOf(schema.safeParse(valid({ accessibilityNeeds: "a".repeat(301) })))).toEqual([
      "accessibilityNeeds",
    ]);
  });

  it("accepts dates from today up to 60 days ahead (Delhi calendar)", () => {
    const { min, max } = preferredDateRange(NOW);
    expect(min).toBe(today);
    expect(schema.safeParse(valid({ preferredDate: min })).success).toBe(true);
    expect(schema.safeParse(valid({ preferredDate: max })).success).toBe(true);
    expect(errorsOf(schema.safeParse(valid({ preferredDate: addDays(min, -1) })))).toEqual([
      "preferredDate",
    ]);
    expect(errorsOf(schema.safeParse(valid({ preferredDate: addDays(max, 1) })))).toEqual([
      "preferredDate",
    ]);
    // Late evening UTC is already the next day in Delhi.
    const lateUtc = new Date("2026-12-10T20:00:00Z");
    expect(preferredDateRange(lateUtc).min).toBe("2026-12-11");
  });

  it("checks pin codes and the step 2 fields on their own", () => {
    const s2 = step2Schema(NOW);
    const base = {
      addressLine: "House 1",
      locality: "Test",
      pinCode: "110001",
      preferredDate: today,
      preferredTimeSlot: "EVENING",
    };
    expect(s2.safeParse(base).success).toBe(true);
    expect(errorsOf(s2.safeParse({ ...base, pinCode: "011001" }))).toEqual(["pinCode"]);
    expect(errorsOf(s2.safeParse({ ...base, preferredTimeSlot: "NIGHT" }))).toEqual([
      "preferredTimeSlot",
    ]);
    expect(s2.safeParse({ ...base, contactName: "x" }).success).toBe(false);
  });
});

describe("change request schema", () => {
  const schema = changeRequestSchema(NOW);
  it("accepts a cancellation with nothing else", () => {
    expect(schema.safeParse({ type: "CANCEL" }).success).toBe(true);
    expect(schema.safeParse({ type: "CANCEL", status: "CANCELLED" }).success).toBe(false);
  });
  it("needs a new date in range and a time for a reschedule", () => {
    expect(
      schema.safeParse({ type: "RESCHEDULE", newDate: addDays(today, 3), newTimeSlot: "MORNING" })
        .success,
    ).toBe(true);
    expect(schema.safeParse({ type: "RESCHEDULE", newDate: addDays(today, 3) }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ type: "RESCHEDULE", newDate: addDays(today, 61), newTimeSlot: "MORNING" })
        .success,
    ).toBe(false);
    expect(schema.safeParse({ type: "DELETE" }).success).toBe(false);
  });
});
