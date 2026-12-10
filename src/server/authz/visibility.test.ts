import { describe, expect, it } from "vitest";

import { practitionerAccess, type VisibilityInput } from "./visibility";

const H = 60 * 60 * 1000;
const start = new Date("2027-01-15T04:30:00Z"); // 10:00 IST
const end = new Date(start.getTime() + 2 * H);
const settings = { visibilityHoursBefore: 24, visibilityHoursAfter: 12 };
const base: VisibilityInput = {
  status: "CONFIRMED",
  practitionerShareConsentAt: new Date("2027-01-10T00:00:00Z"),
  arrivalWindowStart: start,
  arrivalWindowEnd: end,
  completedAt: null,
};
const at = (ms: number) => new Date(ms);

describe("practitioner visibility window", () => {
  it("sees nothing before practitioner-sharing consent", () => {
    expect(practitionerAccess({ ...base, practitionerShareConsentAt: null }, settings, start)).toBe(
      "NONE",
    );
  });

  it("opens exactly 24 hours before the arrival window", () => {
    expect(practitionerAccess(base, settings, at(start.getTime() - 24 * H - 1))).toBe("SUMMARY");
    expect(practitionerAccess(base, settings, at(start.getTime() - 24 * H))).toBe("FULL");
    expect(practitionerAccess(base, settings, start)).toBe("FULL");
  });

  it("closes 12 hours after the window ends when not completed", () => {
    expect(practitionerAccess(base, settings, at(end.getTime() + 12 * H))).toBe("FULL");
    expect(practitionerAccess(base, settings, at(end.getTime() + 12 * H + 1))).toBe("SUMMARY");
  });

  it("closes 12 hours after completion when completed late", () => {
    const completedAt = at(end.getTime() + 3 * H);
    const b = { ...base, status: "COMPLETED" as const, completedAt };
    expect(practitionerAccess(b, settings, at(completedAt.getTime() + 12 * H))).toBe("FULL");
    expect(practitionerAccess(b, settings, at(completedAt.getTime() + 12 * H + 1))).toBe("SUMMARY");
  });

  it("stays open while the visit is in progress", () => {
    const b = { ...base, status: "VISIT_IN_PROGRESS" as const };
    expect(practitionerAccess(b, settings, at(end.getTime() + 48 * H))).toBe("FULL");
  });

  it("shows only a summary before confirmation, after cancellation, or without a window", () => {
    for (const status of ["PRACTITIONER_ASSIGNED", "CANCELLED", "RESCHEDULED"] as const) {
      expect(practitionerAccess({ ...base, status }, settings, start)).toBe("SUMMARY");
    }
    expect(practitionerAccess({ ...base, arrivalWindowStart: null }, settings, start)).toBe(
      "SUMMARY",
    );
  });

  it("follows the settings", () => {
    const s = { visibilityHoursBefore: 2, visibilityHoursAfter: 1 };
    expect(practitionerAccess(base, s, at(start.getTime() - 3 * H))).toBe("SUMMARY");
    expect(practitionerAccess(base, s, at(start.getTime() - 2 * H))).toBe("FULL");
    expect(practitionerAccess(base, s, at(end.getTime() + 2 * H))).toBe("SUMMARY");
  });
});
